"""Phase 32 scoring engine — orchestrates 8 dimensions + cohort normalization.

Public entry point: `run(menu, cohort, *, git_sha=None, image_probe=None) -> EngineResult`.
Pure-python, no I/O, no DB — wrapped by Plan 32-10 pipeline for persistence.

Issue #133: callers may now pass a per-URL HEAD-probe sidecar dict
(``image_probe``) that the polish_hygiene dimension uses to flag broken
asset URLs. The sidecar is forwarded to polish_hygiene only — every
other dimension ignores it. Default-None preserves the pre-#133 contract.
"""
from __future__ import annotations

import logging
from statistics import fmean, pstdev
from collections.abc import Sequence
from typing import TYPE_CHECKING

logger = logging.getLogger(__name__)

from api.services.scoring.dimensions import (
    catalog_breadth,
    compliance_signals,
    content_quality,
    freshness_activity,
    merchandising,
    metadata_completeness,
    polish_hygiene,
    pricing_competitiveness,
)
from api.services.scoring.rubric_version import load_weights, rubric_version
from api.services.scoring.types import (
    CompetitorScore,
    DimensionResult,
    EngineResult,
    NormalizedMenu,
)

if TYPE_CHECKING:
    from api.services.menu_ingest.image_probe import ProbeResult

# Order is LOCKED (D-06) — do not reorder without bumping rubric_version.
_DIMENSION_MODULES = (
    metadata_completeness,
    content_quality,
    pricing_competitiveness,
    polish_hygiene,
    catalog_breadth,
    freshness_activity,
    merchandising,
    compliance_signals,
)


def _score_all(
    menu: NormalizedMenu,
    cohort_list: list[NormalizedMenu],
    *,
    image_probe: 'dict[str, ProbeResult] | None' = None,
    market_tier: str | None = None,
) -> tuple[DimensionResult, ...]:
    """Run every dimension against `menu` using a single, already-materialized
    cohort list.

    Phase 2.1 H-4: callers MUST materialize `cohort` to a list once at the
    pass entry point and pass the same reference here. Previously each
    dimension call did `list(cohort)`, allocating O(cohort size) per
    dimension × 8 dimensions × N+1 menus per pass — 88 materializations
    on a 10-competitor paid run. Cohort is read-only across dimensions
    so sharing the reference is safe.

    Issue #133: polish_hygiene is the only dimension that consumes
    `image_probe`. We special-case the dispatch so other dimensions stay
    on their existing `(menu, cohort)` signature and don't grow ignored
    kwargs.

    Issue #288: pricing_competitiveness now consumes ``market_tier`` so
    the saturated-market floor-leak penalty can fire. Same dispatch
    pattern as image_probe - the other dims stay on the legacy
    ``(menu, cohort)`` signature.
    """
    def _dispatch(m):
        if m is polish_hygiene:
            return m.score(menu, cohort_list, image_probe=image_probe)
        if m is pricing_competitiveness:
            return m.score(menu, cohort_list, market_tier=market_tier)
        return m.score(menu, cohort_list)

    return tuple(_dispatch(m) for m in _DIMENSION_MODULES)


def _normalize_cohort(
    per_menu_dims: dict[str, tuple[DimensionResult, ...]],
    target_menu_id: str,
) -> tuple[dict[str, float], dict[str, 'CohortStats']]:
    """Per-dimension z-score normalization across cohort, clipped to [0, 100].

    For each dimension:
      raw_values = [r.raw_score for each menu's result in that dimension]
      mean, std = pop stats
      if std == 0 or len <= 1: normalized = raw (no-op — D-15 std-zero edge)
      else: z = (target_raw - mean) / std
            z_clipped = max(-2, min(2, z))
            normalized = clip(50 + 25*z_clipped, 0, 100)

    Issue #340: returns (normalized, cohort_stats) so callers can show
    the underlying distribution. cohort_stats only carries an entry for
    dimensions where the std-zero fallback didn't fire - on those the
    normalized score equals the raw and there's no distribution to show.
    """
    from api.services.scoring.types import CohortStats

    normalized: dict[str, float] = {}
    cohort_stats: dict[str, CohortStats] = {}
    target_dims = per_menu_dims[target_menu_id]
    for i, target_r in enumerate(target_dims):
        dim_name = target_r.dimension
        raws = [per_menu_dims[mid][i].raw_score for mid in per_menu_dims]
        if len(raws) <= 1 or pstdev(raws) == 0:
            normalized[dim_name] = target_r.raw_score
            continue
        mean = fmean(raws)
        std = pstdev(raws)
        z = (target_r.raw_score - mean) / std
        z_clipped = max(-2.0, min(2.0, z))
        normalized[dim_name] = max(0.0, min(100.0, 50.0 + 25.0 * z_clipped))
        sorted_raws = sorted(raws)
        median_v = sorted_raws[len(sorted_raws) // 2]
        cohort_stats[dim_name] = CohortStats(
            raws=tuple(raws),
            home_raw=target_r.raw_score,
            home_normalized=normalized[dim_name],
            mean=mean,
            stdev=std,
            minimum=sorted_raws[0],
            maximum=sorted_raws[-1],
            median=median_v,
            sample_size=len(raws),
        )
    return normalized, cohort_stats


def run(
    menu: NormalizedMenu,
    cohort: Sequence[NormalizedMenu],
    *,
    git_sha: str | None = None,
    image_probe: 'dict[str, ProbeResult] | None' = None,
    market_tier: str | None = None,
) -> EngineResult:
    """Compute all 8 dimension scores + cohort-normalized + overall for `menu`.

    `cohort` may or may not include `menu`; the target is always added to the
    per-menu map keyed by dispensary_id. If `cohort` is empty or has only
    `menu`, normalized == raw for every dimension (std-zero fallback).

    `image_probe` (issue #133): optional sidecar dict from
    api.services.menu_ingest.image_probe.probe_menu, keyed by raw image URL.
    Threaded through to polish_hygiene for both home + cohort scoring so
    the cohort normalization still compares like-for-like (a competitor
    with broken assets gets dinged the same way home would). Default-None
    preserves the pre-#133 behavior.

    `market_tier` (issue #288): optional tier descriptor
    ('saturated' / 'mature' / 'emerging' / 'new'). Passed through to
    pricing_competitiveness so the saturated-market floor-leak penalty
    can fire (matching the cohort median in CA / OR / CO is matching a
    race-to-the-bottom). All cohort members score under the SAME tier
    so cohort normalization stays apples-to-apples - we don't want a
    competitor's pricing rebenchmarked under a different rule set
    than home. Default-None preserves the legacy symmetric scoring.
    """
    weights = load_weights()
    # Phase 2.1 H-4: materialize cohort exactly once per run. _score_all
    # used to call list(cohort) per dimension (8x) per menu (N+1) — 88
    # allocations on a 10-competitor pass. The cohort is read-only here.
    cohort_list = list(cohort)
    # Compute raw scores for target + each cohort member.
    # Key by dispensary_id; if one store has several menus, the caller must dedupe.
    per_menu: dict[str, tuple[DimensionResult, ...]] = {}
    per_menu[menu.dispensary_id] = _score_all(
        menu, cohort_list, image_probe=image_probe, market_tier=market_tier,
    )
    # Issue #278: when two cohort dispensaries have menus with the same
    # slug (because the seed data has duplicate menu URLs),
    # keying per_menu by raw dispensary_id silently drops one. Disambiguate
    # by appending a positional suffix on collision so every viable cohort
    # row contributes to cohort normalization and competitor_scores has
    # one entry per cohort row. cohort_by_key maps the disambiguated key
    # back to its NormalizedMenu so the per-competitor score can carry
    # the correct product_count below.
    cohort_by_key: dict[str, NormalizedMenu] = {}
    for idx, c in enumerate(cohort_list):
        if c.dispensary_id == menu.dispensary_id:
            continue
        key = c.dispensary_id
        if key in per_menu:
            disambig = f'{key}__dup{idx}'
            logger.warning(
                'engine_slug_collision',
                extra={
                    'slug': key,
                    'cohort_index': idx,
                    'disambiguated_as': disambig,
                },
            )
            key = disambig
        per_menu[key] = _score_all(
            c, cohort_list, image_probe=image_probe, market_tier=market_tier,
        )
        cohort_by_key[key] = c

    target_dims = per_menu[menu.dispensary_id]
    normalized, cohort_stats = _normalize_cohort(per_menu, menu.dispensary_id)

    overall = sum(weights[d] * normalized[d] for d in weights)

    # Issue #50: also normalize each competitor against the same cohort so
    # the leaderboard can show real per-row scores. The home dispensary is
    # excluded — competitors are scored relative to the SAME population
    # (themselves + home), but the score we surface is for the cohort row
    # only.
    competitor_scores: list[CompetitorScore] = []
    for cid, dims in per_menu.items():
        if cid == menu.dispensary_id:
            continue
        # Issue #340: only the home cohort_stats matter; competitor
        # normalize calls discard their stats output.
        comp_normalized, _ = _normalize_cohort(per_menu, cid)
        comp_overall = sum(weights[d] * comp_normalized[d] for d in weights)
        comp_menu = cohort_by_key.get(cid)
        product_count = len(comp_menu.products) if comp_menu else 0
        # Strip the __dup{idx} suffix so the persisted dispensary_id matches
        # the raw menu ID (consumers like the leaderboard still key by
        # slug, not by the disambiguated engine key).
        surfaced_id = cid.split('__dup', 1)[0]
        competitor_scores.append(
            CompetitorScore(
                dispensary_id=surfaced_id,
                overall_score=comp_overall,
                dimensions_normalized=comp_normalized,
                product_count=product_count,
            )
        )

    return EngineResult(
        rubric_version=rubric_version(git_sha=git_sha),
        dimensions=target_dims,
        normalized=normalized,
        overall_score=overall,
        competitor_scores=tuple(competitor_scores),
        cohort_stats=cohort_stats,
    )
