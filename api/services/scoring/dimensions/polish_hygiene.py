"""Dimension: polish_hygiene -> imagery_quality (functionally).

Issue #126: refocused this scorer on product imagery only. Name validation
contributed almost no signal (~every product has a name) but inflated the
denominator. Today this scorer is purely about image quality:

- has_image: image URL present
- not_placeholder: URL doesn't match a known placeholder/fallback pattern
- not_broken: HEAD probe returned 2xx (issue #133)

Issue #133: when a probe sidecar is supplied (`image_probe` kwarg), the
scorer also flags products whose image URL HEAD-resolved to 4xx/5xx /
timeout.

Issue #134: same sidecar now carries a `low_res` flag on every probe
result whose dimensions we successfully parsed. min(width, height) < 400
counts as low-res; the operator's product cards look like thumbnails to
shoppers even when the URL itself is fine.

The four image checks are MUTUALLY EXCLUSIVE — a product is counted as
bad if ANY of (missing, placeholder, broken, low-res) is true, but
deducted ONCE in the score formula. Tie-break order: missing >
placeholder > broken > low-res (a missing URL can't be anything else;
a placeholder URL we don't bother probing; a broken URL doesn't get a
dimensions read).

The dimension key stays 'polish_hygiene' so we don't break the rubric
contract; the operator-facing label has been renamed to "Polish & Hygiene".
"""
from __future__ import annotations

from typing import TYPE_CHECKING

from api.services.scoring.types import DimensionResult, NormalizedMenu

if TYPE_CHECKING:
    from api.services.menu_ingest.image_probe import ProbeResult

DIMENSION = 'polish_hygiene'

_PLACEHOLDER_IMAGE_TOKENS = (
    'placeholder',
    'default',
    'no-image',
    'no_image',
)


def _has_good_image(url: str | None) -> bool:
    if not url:
        return False
    low = url.lower()
    return not any(tok in low for tok in _PLACEHOLDER_IMAGE_TOKENS)


def score(
    menu: NormalizedMenu,
    cohort: list[NormalizedMenu],
    *,
    image_probe: 'dict[str, ProbeResult] | None' = None,
) -> DimensionResult:
    """Score image quality for a single menu.

    `image_probe`: optional sidecar dict from
    api.services.menu_ingest.image_probe.probe_menu, keyed by raw image URL.
    When None, the broken-image leg is skipped entirely so legacy callers
    (and the existing test suite) see identical behavior to pre-#133.
    """
    if not menu.products:
        return DimensionResult(
            dimension=DIMENSION,
            raw_score=0.0,
            evidence={'reason': 'empty_menu', 'product_count': 0},
        )

    image_missing = 0
    placeholder_image = 0
    broken_image = 0
    low_res_image = 0
    good = 0
    for p in menu.products:
        # Mutually exclusive tie-break: missing > placeholder > broken > low-res.
        if not p.image_url:
            image_missing += 1
            continue
        if not _has_good_image(p.image_url):
            placeholder_image += 1
            continue
        if image_probe is not None:
            probe = image_probe.get(p.image_url)
            if probe is not None and probe.broken:
                broken_image += 1
                continue
            # Issue #134: only count low-res when the parser actually
            # measured dimensions. probe.low_res is None when we never
            # got a successful dimensions read - the operator gets the
            # benefit of the doubt rather than a false ding.
            if probe is not None and probe.low_res is True:
                low_res_image += 1
                continue
        good += 1

    total = len(menu.products)
    raw = 100.0 * good / total
    return DimensionResult(
        dimension=DIMENSION,
        raw_score=raw,
        evidence={
            'good_count': good,
            'total': total,
            'image_missing': image_missing,
            'placeholder_image': placeholder_image,
            # Issue #133: third image-quality check. Always present in
            # evidence so the Polish & Hygiene panel can render the
            # counter; renders 0 when the probe sidecar is absent or
            # every URL passed.
            'broken_image': broken_image,
            # Issue #134: fourth image-quality check. Same shape — always
            # present so the panel can render the count, even when the
            # sidecar is missing or the parser didn't recover dims.
            'low_res_image': low_res_image,
            # Iter Wave-5 (#126): name_bad kept in evidence for backward
            # compatibility with any historical reports / tests; always 0
            # from this point forward since name validation no longer
            # contributes to the score.
            'name_bad': 0,
        },
    )
