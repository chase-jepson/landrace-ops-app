"""Improvement cards generator (issue #51).

Pure-rules engine. Takes the scored EngineResult + home menu + cohort menus
and returns a list of actionable cards ranked by estimated impact on the
overall score. No LLM, no I/O. Deterministic given the same inputs so it
plays nicely with the rubric_version contract.

Each card is shaped:

    {
      "dimension": "metadata_completeness",
      "title": "Add product weights to 1250 SKUs",
      "observation": "Every product in your menu is missing a size...",
      "action": "Map your POS weight field into the menu size column...",
      "estimated_impact": 18.5,           # delta on overall_score (0-100)
      "severity": "high",                 # high | medium | low
    }
"""
from __future__ import annotations

from datetime import date
from typing import Any, TypedDict

from api.services.scoring.state_context import (
    anchor_brands_for,
    is_adult_use,
    regulator_phrase,
)
from api.services.scoring.types import (
    EngineResult,
    NormalizedMenu,
    NormalizedProduct,
)


# Dimension weight is fixed at 1/8 in the engine today (see _persist_results).
# When weights become non-uniform, swap this for engine_result derivation.
_DIM_WEIGHT = 1.0 / 8.0

_SEVERITY_HIGH = 'high'
_SEVERITY_MEDIUM = 'medium'
_SEVERITY_LOW = 'low'

# PR 5.1c (#195): how many affected SKUs to inline on data-quality cards.
# Operators want concrete examples without flooding the card; the full list
# is one click away in the improvement-CSV export.
_EXAMPLE_SKU_LIMIT = 5

# Iter 34: when the home dispensary is already at/above the cohort top quartile
# on a given dimension, emit a "maintain"/"widen the lead" card with a small
# fixed impact so it ranks below real fix opportunities but still surfaces.
_MAINTAIN_IMPACT = 0.5

# Issue #351: the merchandising card branched on distinct brand COUNT (does the
# store carry the cohort-majority brands?) and ignored brand COVERAGE (what % of
# SKUs actually have a brand populated). A store with broad variety but a low
# branded ratio (many brands, but nearly half of the SKUs
# unbranded) fell to the smug "Maintain N-brand assortment" card while the
# merchandising DIMENSION scored it dead last on exactly that branded_ratio.
# When branded coverage is below this floor, surface a "tag your unbranded SKUs"
# card instead - the same fact the dimension penalizes. Matches the dimension's
# 40%-weight branded_ratio component (api/services/scoring/dimensions/merchandising.py).
_MIN_BRANDED_RATIO_FOR_MAINTAIN = 0.85

# Issue #334: separate SKU-count floor for the brand-concentration card
# generator. The extras-panel floor (5 SKUs) is fine for surfacing
# transparency rows, but a 13-SKU edible category with one supplier at
# 8 SKUs reads as noise once it's an action card directing the operator
# to dilute. 20 SKUs is large enough that share shifts of 1-2 SKUs
# can't move a category between bands.
_BRAND_CONCENTRATION_CARD_FLOOR = 20

# PR 5.4 (#257): action-plan tier threshold. Cards at or above this impact
# compete for executive bandwidth in the top-3 sequence; cards below are
# routed to "background hygiene" so they still surface in the full report
# without diluting the headline plan. High-severity cards always stay in
# the action plan regardless of impact (e.g. structural compliance gaps).
_ACTION_TIER_IMPACT_FLOOR = 1.0
_TIER_ACTION = 'action'
_TIER_HYGIENE = 'hygiene'

# Issue #311: NOW/NEXT/LATER capacity-aware bucketing on top of the
# action/hygiene tier. Cards labeled `now` are the operator's first-
# week focus, `next` rounds out the 90-day plan, `later` is background
# hygiene. The bucket fields render through the FE's checkpoint
# Listen/Stabilize/Compound headers.
_BUCKET_NOW = 'now'
_BUCKET_NEXT = 'next'
_BUCKET_LATER = 'later'

# NOW bucket discipline: at most one card per owner so the action plan
# doesn't queue two Buyer-owned cards in week 1 against a single seat,
# and at most three cards total so a single-store GM can hold the list
# in their head.
_NOW_MAX_CARDS_PER_OWNER = 1
_NOW_MAX_TOTAL_CARDS = 3
# Cap NOW-bucket total focused hours at one owner-week per owner. The
# Workload Reality Check assumes 10 focused hours / week for a single-
# store GM (see _FOCUSED_HOURS_PER_WEEK). At 3 owners that's 30 hours
# of week-1 work; below this floor we keep adding cards, above it we
# spill to NEXT.
_NOW_MAX_FOCUSED_HOURS = 30

# Per-dimension primary owner. Mirrors EFFORT_BY_DIM.owner on the FE
# (web-next/components/compare/ImprovementCard.tsx). The bucket-assignment uses just
# the lead seat ('Buyer' even when the full label is 'Buyer (with GM
# weekly walk)') so the per-owner cap counts correctly.
_PRIMARY_OWNER_BY_DIM: dict[str, str] = {
    'metadata_completeness': 'Inventory Manager',
    'content_quality': 'BoH Lead',
    'pricing_competitiveness': 'Buyer',
    'polish_hygiene': 'Assistant Manager',
    'catalog_breadth': 'Buyer',
    'freshness_activity': 'Inventory Manager',
    'merchandising': 'Buyer',
    'compliance_signals': 'BoH Lead',
}


def _classify_tier(card: dict[str, Any]) -> str:
    """Return ``'action'`` or ``'hygiene'`` for a generated card.

    Background hygiene is the right home for sub-1pt cards on a
    single-store report - the 0.5pt lift is noise at the executive
    summary level and crowds out higher-leverage moves. ``high``
    severity always stays in the action plan even when impact is low,
    on the assumption that the severity gate fired for a structural
    reason worth surfacing in the headline.
    """
    impact = card.get('estimated_impact') or 0.0
    severity = card.get('severity')
    if severity == _SEVERITY_HIGH:
        return _TIER_ACTION
    if impact >= _ACTION_TIER_IMPACT_FLOOR:
        return _TIER_ACTION
    return _TIER_HYGIENE


def _home_products_for_filter(menu: NormalizedMenu) -> list[dict]:
    """Issue #326: project the home menu into the dict shape that
    csv_export.filter_affected consumes. Mirrors the smaller
    _home_products_for_export projection in pipeline/executor.py so
    the count computed here matches what the CSV endpoint would
    serve at download time - no risk of drift between 'card promised
    N SKUs' and 'CSV returned M rows'.
    """
    from api.services.scoring.dimensions.polish_hygiene import _has_good_image

    return [
        {
            'id': p.id,
            'name': p.name,
            'brand': p.brand,
            'category': p.category,
            'size': p.size,
            'price_cents': p.price_cents,
            'thc_pct': p.thc_pct,
            'description_len': len(p.description) if p.description else 0,
            'description': p.description,
            'has_image': _has_good_image(p.image_url),
        }
        for p in menu.products
    ]


def _annotate_csv_predicted_count(
    cards: list[dict[str, Any]],
    home_menu: NormalizedMenu,
) -> None:
    """Issue #326: attach a csv_predicted_count to every card whose
    dimension is exportable. The FE uses this to hide the Download
    CSV button when the count is zero, so operators don't click
    through to a 404.

    The count is computed against the SAME predicates the CSV
    endpoint uses (csv_export.GAP_PREDICATES) so the two surfaces
    can't drift. Cards whose dimension doesn't map to an exporter
    leave the field absent and the FE keeps hiding the button on
    those rows.

    Issue #336: when a card declares ``scoped_count`` (the realistic
    week-1/2 target the action actually plans for), the CSV download
    is scoped to that count so the operator gets the prioritized
    subset they'll actually ship - not the whole backlog. The
    full catalog gap stays available on ``backlog_count`` for the
    GM's context. csv_predicted_count tracks the scoped figure so
    the FE hide-button gate stays in lock-step with what the CSV
    endpoint returns.
    """
    from api.services.scoring.csv_export import (
        filter_affected,
        gap_kind_for_card,
    )

    if not home_menu or not home_menu.products:
        return
    products = _home_products_for_filter(home_menu)
    for card in cards:
        gap_kind = gap_kind_for_card(card)
        if gap_kind is None:
            continue
        affected = filter_affected(products, gap_kind)
        backlog = len(affected)
        scoped = card.get('scoped_count')
        if isinstance(scoped, int) and scoped > 0:
            card['csv_predicted_count'] = min(scoped, backlog)
            card.setdefault('backlog_count', backlog)
        else:
            card['csv_predicted_count'] = backlog


def _primary_owner_for_card(card: dict[str, Any]) -> str:
    """Return the lead seat responsible for a card. Falls back to
    'GM' when the dimension isn't in the owner table - the GM is the
    catch-all seat in a single-store operator, so unknown work
    absorbs there rather than disappearing.
    """
    dim = card.get('dimension')
    if dim and dim in _PRIMARY_OWNER_BY_DIM:
        return _PRIMARY_OWNER_BY_DIM[dim]
    return 'GM'


def _assign_now_next_later(cards: list[dict[str, Any]]) -> None:
    """Issue #311: mutate cards in place to attach a `bucket` field
    keyed at 'now' / 'next' / 'later'.

    Bucketing rules:
      - hygiene-tier cards always land in 'later' (they remain
        background maintenance regardless of impact).
      - action-tier cards are sorted by impact desc, then walked top-
        down. A card lands in 'now' when:
          * the owner has no other 'now' card yet (max 1/owner)
          * the running 'now' total card count is below
            _NOW_MAX_TOTAL_CARDS
          * the running 'now' focused-hours total stays below
            _NOW_MAX_FOCUSED_HOURS (or the card itself fits within
            the remaining budget)
      - action cards that don't fit NOW spill to 'next'.

    Cards are expected to already carry the 'tier' field; cards
    without a recognised tier default to 'later'.
    """
    # Stable sort: keep existing input order when impact ties.
    action_cards = sorted(
        (c for c in cards if c.get('tier') == _TIER_ACTION),
        key=lambda c: c.get('estimated_impact') or 0.0,
        reverse=True,
    )
    owners_taken: set[str] = set()
    now_count = 0
    now_hours = 0
    for card in action_cards:
        owner = _primary_owner_for_card(card)
        card_hours = int(card.get('analyst_hours') or 0)
        fits_owner = owner not in owners_taken
        fits_count = now_count < _NOW_MAX_TOTAL_CARDS
        fits_budget = now_hours + card_hours <= _NOW_MAX_FOCUSED_HOURS
        if fits_owner and fits_count and fits_budget:
            card['bucket'] = _BUCKET_NOW
            owners_taken.add(owner)
            now_count += 1
            now_hours += card_hours
        else:
            card['bucket'] = _BUCKET_NEXT
    for card in cards:
        if card.get('tier') != _TIER_ACTION:
            card['bucket'] = _BUCKET_LATER


def generate_cards(
    engine_result: EngineResult,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    *,
    market_tier: str | None = None,
    positioning_chassis: dict[str, Any] | None = None,
    home_state: str | None = None,
) -> list[dict[str, Any]]:
    """Build the improvement_cards list for a paid report.

    Returns 3-7 cards ordered by estimated_impact desc. Each generator
    function returns its highest-impact card given the data, with no
    minimum gap floor — the report ALWAYS surfaces enough actionable
    recommendations even for high-performing menus.

    ``market_tier`` (PR 4.1, #156) lets the pricing rec append a
    tier-aware caveat. ``'unknown'`` (or omitted) emits the old copy
    verbatim so legacy callers keep working.

    ``positioning_chassis`` (PR 5.1d, #219) lets generators reframe
    their copy in light of the home store's chassis. Pricing cards in
    particular use this to acknowledge that a Premium chassis defends
    above-cohort prices and a Value/Volume chassis defends below-cohort
    prices. When ``None``, generators fall back to the chassis-agnostic
    copy verbatim so legacy callers keep working.

    ``home_state`` (issues #305 / #306 / #308 / #312) is the two-letter
    postal code for the home store. Card generators that render
    regulatory references (label-compliance, COA, 280E) substitute the
    correct regulator + rule cite instead of the legacy "NJ Group B /
    NY OCM" placeholder. When ``None`` (legacy callers, missing data),
    generators fall back to the conservative "your state regulator"
    phrase.
    """
    cards: list[dict[str, Any]] = []
    home_dim_normalized = engine_result.normalized
    target_dim_lookup = {d.dimension: d for d in engine_result.dimensions}

    cohort_dim_scores = _cohort_dim_scores(engine_result)
    tier = market_tier or 'unknown'

    # Run each dimension through its bespoke generator. Each returns the
    # most-applicable card given the menu data, regardless of cohort gap
    # (iter 28: high-performing menus still benefit from polish suggestions).
    for fn in (
        _metadata_card,
        _content_card,
        _polish_card,
        _breadth_card,
        _merchandising_card,
        _compliance_card,
        _freshness_card,
        _pricing_card,
    ):
        card = fn(
            home_menu=home_menu,
            cohort_menus=cohort_menus,
            home_dim_normalized=home_dim_normalized,
            cohort_dim_scores=cohort_dim_scores,
            target_dim_lookup=target_dim_lookup,
            market_tier=tier,
            positioning_chassis=positioning_chassis,
            home_state=home_state,
        )
        if card:
            cards.append(_annotate_with_kpis(card))

    # Issue #354 (M1): deduplicate the brand-attribution gap. When the
    # merchandising card fired its tag_unbranded branch, it already owns the
    # "tag your unbranded SKUs" job. If the metadata card also picked the
    # brand-attribution gap (its bigger gap), the same SKUs get two cards and
    # double-roll into effort_hours_total + the bench note. Regenerate the
    # metadata card with the brand branch suppressed so it falls back to the
    # size gap (or its maintain copy) and only one card targets the gap.
    _dedupe_brand_attribution_cards(
        cards,
        home_menu=home_menu,
        home_dim_normalized=home_dim_normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
    )

    # PR 2.4 (#179): Flower 3.5g is the highest-volume basket in cannabis
    # retail. A missing mid-band there is a five-alarm finding the operator
    # should see in Top 3, not buried in the Deeper Signals panel. Run this
    # AFTER the per-dimension cards so we can promote it independently.
    flower_mid_card = _flower_mid_band_card(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
    )
    if flower_mid_card:
        cards.append(_annotate_with_kpis(flower_mid_card))

    # PR 5.1c (#194): missing-mid findings outside of Flower 3.5g (e.g.
    # Flower 1g, Vape 0.5g, Edible 10mg) used to live only in the Deeper
    # Signals panel. Surface them in the action plan so the operator sees
    # the load-bearing menu-architecture finding alongside the other recs.
    mid_band_card = _mid_band_card(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
    )
    if mid_band_card:
        cards.append(_annotate_with_kpis(mid_band_card))

    # Issue #298: promote tier-band fragmented + missing-anchor verdicts
    # to first-class cards so operators see the specific clusters to
    # collapse and the structural anchor gap, not just a generic
    # 'fill missing mid-tier' rec.
    fragmented_card = _fragmented_clusters_card(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
    )
    if fragmented_card:
        cards.append(_annotate_with_kpis(fragmented_card))

    missing_anchor_card = _missing_anchor_card(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
    )
    if missing_anchor_card:
        cards.append(_annotate_with_kpis(missing_anchor_card))

    # Issue #313 / #288: saturated-market flower-floor panel. In OR/CO
    # wholesale flower sits at-or-below cost; a home priced below the
    # cohort median is bleeding margin while the rubric reads 'on par'.
    # The card fires only when market_tier='saturated' AND the home's
    # flower price_index drops below 95 so emerging-market operators
    # aren't told to lift prices into a moving median.
    flower_floor_card = _saturated_flower_floor_card(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
        market_tier=tier,
    )
    if flower_floor_card:
        cards.append(_annotate_with_kpis(flower_floor_card))

    # Issue #287: brand-concentration risk cards. The extras panel has
    # been computing risk_band per (category, brand) since #218 but the
    # finding lived in the deeper panels - the review
    # independently flagged this in 3 of 4 markets as a critical Buyer
    # surface. Promote each high/critical row to a first-class action
    # card so operators see vendor-DD risk at the same altitude as
    # pricing + breadth.
    #
    # Issue #328: brand-house chains run deliberately narrow assortments
    # against the banner standards - concentration in banner categories
    # IS the strategy. The cards still get suppressed but the rows stay
    # in extras.brand_concentration for transparency.
    for concentration_card in _brand_concentration_cards(
        home_menu=home_menu,
        positioning_chassis=positioning_chassis,
    ):
        cards.append(_annotate_with_kpis(concentration_card))

    # Issue #318: calendar-peak-aware card. When the next industry peak
    # is 4-12 weeks out AND the home is under-stocked in the peak's
    # category vs the cohort, surface a build-before-peak card so the
    # generic calendar callout converts to category-specific action.
    peak_card = _calendar_peak_category_card(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
    )
    if peak_card:
        cards.append(_annotate_with_kpis(peak_card))

    # Top 7 by estimated_impact, smallest cards trimmed first.
    cards.sort(key=lambda c: c['estimated_impact'], reverse=True)
    cards = cards[:7]

    # PR 5.4 (#257): tag each card with a tier so the frontend can split
    # the action plan top-3 sequence from the background-hygiene
    # subsection. Tier classification happens AFTER ranking so the order
    # the engine produces is preserved within each tier - the FE sorts
    # by impact within action-vs-hygiene if it needs a different cut.
    for card in cards:
        card['tier'] = _classify_tier(card)
    # Issue #311: bucket cards into NOW/NEXT/LATER with per-owner +
    # focused-hour caps so the action plan stays capacity-feasible.
    _assign_now_next_later(cards)
    # Issue #326: persist csv_predicted_count on every card whose
    # dimension is exportable. The FE consumes this to hide the
    # Download CSV affordance before the click - the legacy flow
    # showed the button on every card and only surfaced an empty CSV
    # via a 404 after download. The count is computed against the
    # SAME predicates the CSV endpoint uses (csv_export.GAP_PREDICATES)
    # so the count can't drift from the eventual download.
    _annotate_csv_predicted_count(cards, home_menu)
    return cards


def _dedupe_brand_attribution_cards(
    cards: list[dict[str, Any]],
    *,
    home_menu: NormalizedMenu,
    home_dim_normalized: dict[str, float],
    cohort_dim_scores: dict[str, list[float]],
    target_dim_lookup: dict[str, Any],
) -> None:
    """Issue #354 (M1): mutate ``cards`` in place so only ONE card targets the
    brand-attribution gap.

    The merchandising ``tag_unbranded`` card and the metadata card can both
    fire against the identical unbranded-SKU gap (the merchandising card on a
    low branded_ratio; the metadata card when brand is its bigger missing
    field). That double-counts the same job in effort_hours_total and the
    bench-absorption note and burns a card slot.

    When the tag_unbranded card is present, the metadata card is regenerated
    with ``suppress_brand=True`` so it surfaces the size gap (or its maintain
    copy) instead. If the regenerated card is None it is dropped.
    """
    has_tag_unbranded = any(
        c.get('card_template') == 'merchandising:tag_unbranded' for c in cards
    )
    if not has_tag_unbranded:
        return

    for idx, card in enumerate(cards):
        if card.get('dimension') != 'metadata_completeness':
            continue
        if 'brand' not in (card.get('title') or '').lower():
            continue
        replacement = _metadata_card(
            home_menu=home_menu,
            cohort_menus=[],
            home_dim_normalized=home_dim_normalized,
            cohort_dim_scores=cohort_dim_scores,
            target_dim_lookup=target_dim_lookup,
            suppress_brand=True,
        )
        if replacement is None:
            cards.pop(idx)
        else:
            cards[idx] = _annotate_with_kpis(replacement)
        return


# ---------------------------------------------------------------------------
# Cohort stats helpers
# ---------------------------------------------------------------------------


def _cohort_dim_scores(er: EngineResult) -> dict[str, list[float]]:
    """For each dimension, the list of normalized scores across the cohort.
    Used to compute top-quartile thresholds the home dispensary should beat."""
    out: dict[str, list[float]] = {}
    for cs in er.competitor_scores or ():
        for dim, score in cs.dimensions_normalized.items():
            out.setdefault(dim, []).append(score)
    return out


def _top_quartile(values: list[float]) -> float | None:
    if not values:
        return None
    sv = sorted(values)
    idx = max(0, int(len(sv) * 0.75) - 1)
    return sv[idx]


def _gap_to_top_quartile(home_score: float, cohort_scores: list[float]) -> float:
    """Score the home dispensary trails the cohort's top-quartile threshold by.
    Returns 0 if the home is already at or above the top quartile."""
    tq = _top_quartile(cohort_scores)
    if tq is None:
        return 0.0
    return max(0.0, tq - home_score)


def _impact(dim_gap: float) -> float:
    """Estimated overall-score lift from closing a dimension gap.

    This counts each of the 8 dimensions the same, also with custom weights.
    We assume the
    operator can close ~70% of the gap with reasonable effort — the rest is
    structural (e.g. carrying brands competitors carry).
    """
    return round(dim_gap * _DIM_WEIGHT * 0.7, 2)


def _normalize_brand_key(brand: str | None) -> str:
    """Issue #295: lowercase / strip / collapse whitespace so the brand-
    pickup card doesn't surface a brand the home already carries under
    a different capitalization or with stray punctuation. Conservative
    on purpose - we don't try to alias 'Banner City' vs 'Banner'; we
    only collapse formatting drift that comes from the menu input.
    """
    if not brand:
        return ''
    return ' '.join(brand.strip().lower().split())


# Issue #351: brand "populated" test, kept byte-for-byte in sync with the
# merchandising dimension's branded count (dimensions/merchandising.py) so the
# card and the score agree on what counts as branded.
_UNBRANDED_SENTINELS = ('', 'unknown', 'n/a', 'none')


def _has_brand(brand: str | None) -> bool:
    """True when a product has a real brand populated (matches the merchandising
    dimension's branded test)."""
    return bool(brand) and brand.strip().lower() not in _UNBRANDED_SENTINELS


def _branded_ratio(menu: NormalizedMenu) -> float:
    """Fraction of products with a real brand populated. 1.0 for an empty menu
    so the empty-menu path is handled elsewhere (it never reaches this card)."""
    total = len(menu.products)
    if not total:
        return 1.0
    branded = sum(1 for p in menu.products if _has_brand(p.brand))
    return branded / total


def _severity(impact: float) -> str:
    if impact >= 4.0:
        return _SEVERITY_HIGH
    if impact >= 1.5:
        return _SEVERITY_MEDIUM
    return _SEVERITY_LOW


def _format_examples(affected: list[NormalizedProduct], total: int) -> str:
    """PR 5.1c (#195): Render an inline example line for a data-quality card.

    Operators want to know WHICH SKUs to fix without downloading a CSV.
    Returns a string starting with 'Examples: ...' for affected products,
    listing up to ``_EXAMPLE_SKU_LIMIT`` SKUs by stable order (by name).
    Returns an empty string when no products are affected.

    Each example is formatted as ``Name (Brand)``, or just ``Name`` when
    the product carries no brand attribution. ``total`` is the full
    affected count - included only when it exceeds the example count.
    """
    if not affected:
        return ''
    ordered = sorted(affected, key=lambda p: (p.name or '', p.id or ''))
    sample = ordered[:_EXAMPLE_SKU_LIMIT]
    parts: list[str] = []
    for p in sample:
        name = (p.name or '').strip() or '(unnamed)'
        brand = (p.brand or '').strip()
        parts.append(f'{name} ({brand})' if brand else name)
    examples = ', '.join(parts)
    if total > len(sample):
        return (
            f'Examples: {examples}. Full list of {total} SKUs in the '
            f'improvement CSV.'
        )
    return f'Examples: {examples}.'


# ---------------------------------------------------------------------------
# Per-dimension card generators
# ---------------------------------------------------------------------------


def _metadata_card(*, home_menu, cohort_menus, home_dim_normalized,
                   cohort_dim_scores, target_dim_lookup,
                   suppress_brand: bool = False, **_) -> dict | None:
    """Highlight metadata fields (size, brand) that are missing on the home menu.

    Issue #354 (M1): when ``suppress_brand`` is True the brand-attribution gap
    is owned by the merchandising ``tag_unbranded`` card, so the metadata card
    skips its brand branch and surfaces the size gap instead. This stops the
    same unbranded-SKU job from being counted twice across two cards (and from
    double-rolling into effort_hours_total + the bench-absorption note).
    """
    dim = 'metadata_completeness'
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))

    products = list(home_menu.products)
    total = len(products)
    if total == 0:
        return None

    missing_size_skus = [p for p in products if not p.size]
    missing_brand_skus = [p for p in products if not p.brand]
    missing_size = len(missing_size_skus)
    missing_brand = len(missing_brand_skus)

    # Pick the bigger gap and remember which SKUs back it so we can inline
    # examples in the observation (PR 5.1c, #195). Issue #354 (M1): when the
    # brand gap is deduped to the merchandising card, only the size gap is in
    # scope here.
    if missing_brand > missing_size and not suppress_brand:
        field = 'brand attribution'
        count = missing_brand
        affected_skus = missing_brand_skus
    else:
        field = 'product weights/sizes'
        count = missing_size
        affected_skus = missing_size_skus
    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT

    if count > 0:
        pct = round(100 * count / total)
        title = f'Add {field} to {count} of your {total} SKUs'
        observation = (
            f'{pct}% of your products are missing {field}. '
            f"Top-performing nearby competitors keep this near zero."
        )
        examples = _format_examples(affected_skus, count)
        if examples:
            observation = f'{observation} {examples}'
        action = (
            f'Map your POS {field.split("/")[0]} field into your menu so the '
            f'spec shows alongside the price. This is the single biggest data '
            f'fix for shoppers comparing identical SKUs across stores.'
        )
    else:
        # Iter 34: home is fully attributed - emit a "widen the lead" card.
        title = 'Maintain 100% size + brand attribution as you expand'
        observation = (
            f'All {total} of your SKUs carry both size and brand. That puts '
            f'you ahead of the cohort median. The risk is regression as new '
            f'SKUs onboard.'
        )
        action = (
            'Add a save-time validation in your POS that blocks publish when '
            'size or brand is empty. Audit weekly via your menu CSV export.'
        )
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
    }


# Issue #336: scoped week-1/2 target per card mechanic. The action body
# for description / image work plans for a top-N subset (not the full
# backlog). Surfacing scoped vs backlog explicitly keeps the title,
# proof_number, csv_predicted_count and effort_hours in a coherent
# ratio - a 30-SKU pass is 20h whether the backlog is 80 or 1,000.
_CONTENT_SCOPED_TARGET_REWRITE = 30
_CONTENT_SCOPED_TARGET_MAINTAIN = 50
_POLISH_SCOPED_TARGET = 20


def _scope_card_counts(card: dict[str, Any], *, scoped: int, backlog: int) -> None:
    """Issue #336: attach scoped_count + backlog_count to a card so the
    FE can render the two-number framing ("top-30 SKUs (1,000 in
    backlog)") and the CSV export can truncate to the prioritized
    subset. ``scoped`` is clamped to ``backlog`` so a 20-SKU target
    against a 5-SKU gap reports the honest 5/5.
    """
    if backlog <= 0:
        return
    card['scoped_count'] = min(scoped, backlog)
    card['backlog_count'] = backlog


def _scoped_title(*, mechanic: str, scoped: int, backlog: int) -> str:
    """Issue #336: scoped-first title with backlog in parens when the
    full gap exceeds the realistic week target. When the backlog is
    already within reach, render the plain number without the parens
    so we don't fake a backlog ("Write descriptions for 8 SKUs"
    reads better than "Write descriptions for your top-8 SKUs (8 in
    backlog)").
    """
    if backlog <= scoped:
        return f'{mechanic} for {backlog} SKUs'
    return f'{mechanic} for your top-{scoped} SKUs ({backlog} in backlog)'


def _content_card(*, home_menu, cohort_menus, home_dim_normalized,
                  cohort_dim_scores, target_dim_lookup, **_) -> dict | None:
    """Description quality."""
    dim = 'content_quality'
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))
    products = list(home_menu.products)
    total = len(products)
    if total == 0:
        return None
    no_desc_skus = [p for p in products if not p.description]
    short_desc_skus = [
        p for p in products
        if p.description and len(p.description) < 60
    ]
    no_desc = len(no_desc_skus)
    short_desc = len(short_desc_skus)
    affected = no_desc + short_desc
    affected_skus = no_desc_skus + short_desc_skus
    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT

    if affected > 0:
        scoped = _CONTENT_SCOPED_TARGET_REWRITE
        title = _scoped_title(
            mechanic='Write descriptions',
            scoped=scoped,
            backlog=affected,
        )
        # Issue #354 (L1): when no SKUs are fully missing a description, the
        # leading "0 of N products have no description" clause is noise (the
        # polish card already branches on a zero count). Lead with the
        # under-60-char count instead.
        if no_desc == 0:
            observation = (
                f'{short_desc} of {total} products have descriptions under '
                f'60 characters. Listings without context lose conversion to '
                f'better-described inventory.'
            )
        else:
            observation = (
                f'{no_desc} of {total} products have no description and '
                f'{short_desc} have descriptions under 60 characters. Listings '
                f'without context lose conversion to better-described inventory.'
            )
        examples = _format_examples(affected_skus, affected)
        if examples:
            observation = f'{observation} {examples}'
        action = (
            f'For the top-{scoped} SKUs by sales velocity, write 2-3 '
            f'sentences covering strain genetics, expected effect, and '
            f'a flavor note. Reuse the brand sheet where the manufacturer '
            f'provides it.'
        )
        card = {
            'dimension': dim,
            'title': title,
            'observation': observation,
            'action': action,
            'estimated_impact': impact,
            'severity': _severity(impact),
            'card_template': 'content_quality:rewrite_top_scoped',
        }
        _scope_card_counts(card, scoped=scoped, backlog=affected)
        return card
    scoped = _CONTENT_SCOPED_TARGET_MAINTAIN
    title = 'Lengthen product descriptions to 80+ chars on top SKUs'
    observation = (
        f'All {total} SKUs carry a description, which beats the cohort. '
        f'Stretching the top movers to 80+ chars with effect + flavor + '
        f'genetics tightens up SEO and reduces bounce on PDP.'
    )
    action = (
        f'Pick your top-{scoped} SKUs by sales and rewrite to a 3-line '
        f'template covering: 1) strain genetics, 2) expected effect, 3) '
        f'flavor + best-fit occasion. Most brand portals provide ready '
        f'text.'
    )
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
        'card_template': 'content_quality:maintain_lengthen',
    }


def _polish_card(*, home_menu, cohort_menus, home_dim_normalized,
                 cohort_dim_scores, target_dim_lookup, **_) -> dict | None:
    """Image hygiene + name quality."""
    dim = 'polish_hygiene'
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))
    products = list(home_menu.products)
    total = len(products)
    if total == 0:
        return None
    no_image_skus = [p for p in products if not p.image_url]
    placeholder_image_skus = [
        p for p in products
        if p.image_url and 'placeholder' in (p.image_url or '').lower()
    ]
    no_image = len(no_image_skus)
    placeholder_image = len(placeholder_image_skus)
    affected = no_image + placeholder_image
    affected_skus = no_image_skus + placeholder_image_skus
    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT

    if affected > 0:
        # PR 5.8: title and observation reflect what is actually present.
        # When 0 listings are fully missing imagery, calling the issue
        # 'placeholder/missing' double-counts in the reader's head and the
        # observation contradicts itself ('0 products have no image'). Same
        # the other way for placeholder-free menus. Mixed presence keeps
        # the combined phrasing.
        #
        # Issue #336: title leads with the scoped week-1 target (top-N)
        # and surfaces the backlog count in parens. Effort/proof_number
        # are sized for the scoped target, so the title math must match
        # what the action and proof are actually planning for.
        scoped = _POLISH_SCOPED_TARGET
        if no_image > 0 and placeholder_image > 0:
            mechanic = 'Replace placeholder/missing images'
            observation = (
                f'{no_image} products have no image and {placeholder_image} use '
                f'placeholder art. Listings without product photos consistently '
                f'underperform in the cohort - shoppers comparison-shop with '
                f'images first, price second.'
            )
        elif placeholder_image > 0:
            mechanic = 'Replace placeholder product images'
            observation = (
                f'{placeholder_image} listings use placeholder art instead of '
                f'a real product photo. Listings without genuine product '
                f'imagery consistently underperform in the cohort - shoppers '
                f'comparison-shop with images first, price second.'
            )
        else:
            mechanic = 'Replace missing product images'
            observation = (
                f'{no_image} listings have no image at all. Listings without '
                f'product photos consistently underperform in the cohort - '
                f'shoppers comparison-shop with images first, price second.'
            )
        title = _scoped_title(mechanic=mechanic, scoped=scoped, backlog=affected)
        examples = _format_examples(affected_skus, affected)
        if examples:
            observation = f'{observation} {examples}'
        action = (
            f'Pull manufacturer-supplied PDP images from the brand portals '
            f'or shoot in-store. Prioritize flower and vape, the categories '
            f'where shoppers comparison-shop the hardest. Target the '
            f'top-{scoped} highest-velocity SKUs first - that is what the '
            f'effort budget and proof_number are sized for.'
        )
        card = {
            'dimension': dim,
            'title': title,
            'observation': observation,
            'action': action,
            'estimated_impact': impact,
            'severity': _severity(impact),
            'card_template': 'polish_hygiene:image_replace',
        }
        _scope_card_counts(card, scoped=scoped, backlog=affected)
        return card
    title = 'Audit images monthly to keep placeholder count at zero'
    observation = (
        f'All {total} listings have non-placeholder imagery, beating '
        f'the cohort median. The risk is regression when new SKUs onboard '
        f'and inherit a default placeholder.'
    )
    action = (
        'Add a save-time validator that rejects publish on a known '
        'placeholder URL. Run a monthly diff vs your image CDN to catch '
        'broken links before shoppers do.'
    )
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
        'card_template': 'polish_hygiene:image_audit',
    }


def _breadth_card(*, home_menu, cohort_menus, home_dim_normalized,
                  cohort_dim_scores, target_dim_lookup,
                  home_state: str | None = None,
                  positioning_chassis: dict[str, Any] | None = None,
                  **_) -> dict | None:
    """Catalog breadth - categories the home doesn't cover that the cohort does.

    PR 5.1a (#160, #200, #201): the "Stock {missing} to round out your catalog"
    branch was firing for narrow-and-deep premium stores, stores where
    accessory volume sits at a single outlier, and over-assorted stores that
    don't need more breadth. The missing-category branch now suppresses for
    the same shapes the brand-pickup card filters, plus a per-category
    outlier-concentration gate that targets accessories specifically.

    When the rec DOES fire and accessory is among the missing categories,
    the action copy leads with basket-builder economics ($15-$30 attach,
    no 280E excise on the accessory portion) instead of the previous
    search-rankings framing.

    Issue #328: brand-house chains (Cookies, Stiiizy, etc.) run
    deliberately narrow assortments against banner standards. The
    missing-categories branch tells them to widen the catalog - the
    inverse of the banner strategy. When chassis == 'brand_house',
    reframe the missing list as a banner-conversation question
    ("Confirm with banner whether to extend roster") instead of a
    stock-it directive.
    """
    dim = 'catalog_breadth'
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))
    home_cats = {p.category for p in home_menu.products if p.category}
    cohort_cats: dict[str, int] = {}
    for m in cohort_menus:
        present = {p.category for p in m.products if p.category}
        for c in present:
            cohort_cats[c] = cohort_cats.get(c, 0) + 1
    missing = [
        c for c, n in cohort_cats.items()
        if c not in home_cats and n >= len(cohort_menus) * 0.5 and c != 'other'
    ]
    # Issue #328: brand-house chassis check. Captured before the missing-
    # category copy fork so we can swap to banner-conversation framing.
    chassis = positioning_chassis or {}
    is_brand_house = chassis.get('chassis') == 'brand_house'
    banner_label = chassis.get('banner') if is_brand_house else None
    # Also surface "thin coverage" - categories where home has < 5 SKUs but
    # cohort majority carries depth.
    home_depth: dict[str, int] = {}
    for p in home_menu.products:
        if p.category:
            home_depth[p.category] = home_depth.get(p.category, 0) + 1
    thin = sorted(
        [c for c, n in home_depth.items() if 0 < n < 5 and cohort_cats.get(c, 0) >= len(cohort_menus) * 0.5],
        key=lambda c: home_depth[c],
    )
    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT

    # PR 5.1a: filter missing categories through the suppression gates.
    # Over-assorted, narrow-and-deep stores don't need MORE breadth; for
    # the accessory category specifically, drop it when the cohort signal
    # is dominated by a single outlier menu.
    if missing:
        missing = [
            c for c in missing
            if not _should_suppress_missing_category(
                category=c,
                home_menu=home_menu,
                cohort_menus=cohort_menus,
            )
        ]

    if missing and is_brand_house:
        # Issue #328: brand-house chains run banner-defined category
        # rosters. Telling them to "Stock X to round out your catalog"
        # inverts the banner strategy. Reframe as a banner-relationship
        # conversation so the operator knows to surface it with their
        # banner rep rather than acting unilaterally.
        banner = banner_label or 'banner'
        cat_str = ', '.join(sorted(missing))
        title = f'Confirm {banner} banner roster for {cat_str}'
        observation = (
            f'{banner} runs a defined category roster. Your cohort '
            f'carries {cat_str} but you do not - this is a banner-'
            f'relationship question, not a stock-it call. Acting '
            f'unilaterally risks breaking banner contract terms.'
        )
        action = (
            f'Surface this with your {banner} banner rep on the next '
            f'standing call: is {cat_str} on the approved roster for '
            f'this market tier? If yes, request the SKU list and the '
            f'mandatory-vs-optional split. If no, document the rationale '
            f'so the Buyer stops chasing the gap. Time-box at 2 weeks.'
        )
        return {
            'dimension': dim,
            'title': title,
            'observation': observation,
            'action': action,
            'estimated_impact': impact,
            'severity': _severity(impact),
        }
    if missing:
        cat_str = ', '.join(sorted(missing))
        # Issue #263: "Add a accessory category" was ungrammatical when
        # the leading word started with a vowel. Reframe as "Stock ..."
        # so the sentence reads naturally regardless of category name.
        title = f'Stock {cat_str} to round out your catalog'
        observation = (
            f'At least half of your nearby competitors carry products in '
            f'{cat_str}; you currently carry none. This is the single most '
            f'common reason a shopper picks a competitor for a basket-builder.'
        )
        # PR 5.1a (#200): when accessory is in the missing list, lead with
        # the basket-builder economics, not the search-rankings vanity
        # metric. Accessories attach margin without 280E excise weight.
        #
        # Issue #308: the "no 280E excise on the accessory portion" line
        # only makes sense in adult-use states - PA/MD/DE/etc operators
        # face different tax math and shouldn't see a rec keyed to rec-
        # market economics. Fall back to the chassis-agnostic basket
        # framing when the home isn't in an adult-use market.
        if 'accessory' in missing:
            if is_adult_use(home_state):
                action = (
                    f'Stocking 5-10 accessory SKUs (grinders, papers, '
                    f'batteries) attaches +$15-$30 per basket with no 280E '
                    f'excise on the accessory portion. Bundle math beats '
                    f'within-category depth for AOV lift. Cover the rest '
                    f'of {cat_str} by starting with whatever your top '
                    f'brands already have on their roadmap.'
                )
            else:
                action = (
                    f'Stocking 5-10 accessory SKUs (grinders, papers, '
                    f'batteries) attaches +$15-$30 per basket. Bundle '
                    f'math beats within-category depth for AOV lift. '
                    f'Cover the rest of {cat_str} by starting with '
                    f'whatever your top brands already have on their '
                    f'roadmap.'
                )
        else:
            action = (
                f'Bring in 5-10 SKUs across {cat_str} starting with whatever '
                f'your top brands already have on their roadmap. Even thin '
                f'coverage will pull search rankings.'
            )
    elif thin:
        cat_str = ', '.join(thin[:3])
        title = f'Deepen your {cat_str} selection'
        observation = (
            f'You carry these categories but with fewer than 5 SKUs each: '
            f'{cat_str}. Cohort competitors keep depth above the search '
            f'fold. Thin selections lose to "filter by category" shoppers.'
        )
        action = (
            f'Aim for at least 5-8 SKUs per category across price tiers '
            f'(value, mid, premium). Start with the brands already on your '
            f'menu in adjacent categories.'
        )
    else:
        cat_count = len(home_cats)
        title = 'Keep your top sellers stocked across every category'
        observation = (
            f'Your catalog spans {cat_count} categories at parity with the '
            f'cohort leaders. Maintaining depth is the new lever; out-of-stocks '
            f'in your strongest categories will tip share to neighbors.'
        )
        action = (
            'Set a 7-day stock-out alert per category. Reorder cycle should '
            'be tightest on flower and vape, your highest-velocity segments.'
        )
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
    }


def _merchandising_card(*, home_menu, cohort_menus, home_dim_normalized,
                        cohort_dim_scores, target_dim_lookup,
                        home_state: str | None = None,
                        positioning_chassis: dict[str, Any] | None = None,
                        **_) -> dict | None:
    """Brand variety + THC band coverage.

    PR 4.3 (closes #155, #172, #177, #191, #196, #199, #231): the prior
    "Pick up 5 brands your competitors all carry" rec fired indiscriminately,
    telling over-assorted, focused, and sub-scale stores to add MORE brands
    without naming what to cut. The card now gates on four conditions before
    firing the "surface brands" branch and falls through to the "maintain
    assortment with rotating exclusives" branch when any gate trips.

    Gates (ALL must pass to fire the brands-list branch):
      1. Cohort carriage rate >= 60% (raised from 50%) so we only surface
         brands the cohort genuinely converges on.
      2. Home is NOT over-assorted: home brand_count < cohort median + 5.
      3. Home is NOT "Focused" (narrow-and-deep): brand_count < 30 AND
         median_skus_per_brand >= 5 means the assortment is intentionally
         tight - don't recommend brand expansion.
      4. Home is NOT sub-scale: home product_count is not in the cohort's
         bottom 25th percentile by product_count (working capital constraint).

    When any gate fails OR there are no missing brands, the card falls back
    to the "maintain X-brand assortment with rotating exclusives" copy,
    which is the right card for over-assorted / focused / sub-scale stores.
    """
    dim = 'merchandising'
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))
    home_brands = {p.brand for p in home_menu.products if p.brand}
    # Issue #295: the "you don't carry X" rec was emitting brands the
    # home demonstrably already stocked because the set-membership test
    # was case- and whitespace-sensitive. 'Verano' vs ' verano ' vs
    # 'VERANO' all read as different brands. Build a normalised lookup
    # to back the missing-brand filter so we only surface brands the
    # home genuinely does not have.
    home_brand_keys = {_normalize_brand_key(b) for b in home_brands if b}
    cohort_brand_counts: dict[str, int] = {}
    for m in cohort_menus:
        for p in m.products:
            if p.brand:
                cohort_brand_counts[p.brand] = cohort_brand_counts.get(p.brand, 0) + 1

    # Gate 1: raise carriage threshold from 50% to 60%. The card only fires
    # when the cohort genuinely converges on a brand, not a bare majority.
    cohort_size = len(cohort_menus)
    threshold = max(2, int(cohort_size * 0.6 + 0.999))  # ceil(0.6 * cohort_size)
    carriage_pct = 60
    missing_brands = sorted(
        [
            b for b, n in cohort_brand_counts.items()
            if n >= threshold and _normalize_brand_key(b) not in home_brand_keys
        ],
        key=lambda b: -cohort_brand_counts[b],
    )[:5]

    suppress_brand_pickup = _should_suppress_brand_pickup(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
        home_brands=home_brands,
    )

    # Issue #320: brand-house operators (Cookies, Stiiizy, Sunnyside,
    # etc.) run deliberately narrow assortments against banner standards.
    # Telling them to surface cohort-majority brands inverts the strategy.
    # When the positioning chassis came back as brand_house, swap the
    # brand-pickup branch for a banner-aware 'deepen banner depth' rec.
    chassis = positioning_chassis or {}
    is_brand_house = chassis.get('chassis') == 'brand_house'
    banner_label = chassis.get('banner') if is_brand_house else None

    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT

    if is_brand_house:
        # Banner-aware rec: the moat is depth on banner SKUs, not
        # cohort breadth. Operators reading the report should see a
        # rec that names the banner and the depth lever, not a generic
        # 'add 5 cohort-majority brands' callout.
        banner = banner_label or 'banner'
        title = f'Deepen {banner} banner SKU coverage'
        observation = (
            f'You operate under the {banner} banner. Brand-house chains '
            f'win on banner depth and exclusivity, not cohort-wide '
            f'breadth - shoppers came for the brand. Cohort-majority '
            f'brand picks would dilute the banner story rather than '
            f'reinforce it.'
        )
        action = (
            f'Audit {banner} SKU coverage against the latest banner '
            f'catalogue and lock in the highest-velocity in-banner SKUs '
            f'you are missing. Reserve secondary brand picks for '
            f'category gaps the banner cannot fill (accessories, '
            f'house-of-house complementaries).'
        )
        template = 'merchandising:banner_depth'
    elif missing_brands and not suppress_brand_pickup:
        title = (
            f"Surface {len(missing_brands)} cohort-majority brands for the "
            f"Buyer's next walk"
        )
        observation = (
            f'These brands appear in {carriage_pct}% or more of nearby menus '
            f'but not yours: {", ".join(missing_brands)}. Brand-loyal shoppers '
            f'route to whichever store carries their pick.'
        )
        action = (
            "Theme for the Buyer to validate, NOT a procurement directive. "
            "The Buyer should: (1) confirm in-state distribution availability "
            "for each brand; (2) pull the COA pipeline + label compliance "
            f"check ({regulator_phrase(home_state)}); (3) identify a paired "
            "SKU cut from the existing tail per the \"fund every add with a "
            "cut\" rule; (4) one-SKU pilot per brand for 30 days before "
            "broader assortment. The GM's cadence is the weekly Buyer walk, "
            "not a direct vendor call."
        )
        template = 'merchandising:brand_pickup'
    elif _branded_ratio(home_menu) < _MIN_BRANDED_RATIO_FOR_MAINTAIN:
        # Issue #351: the store may carry every cohort-majority brand by NAME,
        # but if a large share of its SKUs have no brand populated at all, the
        # merchandising dimension scores it low on branded_ratio - so the
        # right rec is to TAG those SKUs, not to "maintain" and chase
        # exclusives. Brand tagging lifts merchandising AND feeds metadata.
        total = len(home_menu.products)
        unbranded = total - sum(
            1 for p in home_menu.products if _has_brand(p.brand)
        )
        pct_unbranded = round(100 * unbranded / total) if total else 0
        title = f'Add brand attribution to {unbranded} unbranded SKUs'
        observation = (
            f'{pct_unbranded}% of your {total} SKUs ({unbranded} products) have '
            f'no brand assigned. Brand-loyal shoppers filter and search by '
            f'brand - unbranded SKUs are invisible to that intent and drag '
            f'your merchandising score below the cohort.'
        )
        action = (
            'Tag the unbranded SKUs with their real brand, starting with your '
            'highest-velocity categories (flower, vape). Pull the brand from '
            'the product label / COA where the menu feed dropped it; set a '
            'standing rule that no SKU goes live without a brand field.'
        )
        impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT
        return {
            'dimension': dim,
            'title': title,
            'observation': observation,
            'action': action,
            'estimated_impact': impact,
            'severity': _severity(impact),
            'adds_skus': False,
            'card_template': 'merchandising:tag_unbranded',
        }
    else:
        brand_count = len(home_brands)
        title = f'Maintain {brand_count}-brand assortment with rotating exclusives'
        observation = (
            f'You carry every cohort-majority brand. The next lever is '
            f'depth + exclusivity: high-velocity SKUs from a couple of '
            f'brands competitors do not yet stock create destination traffic.'
        )
        action = (
            'Negotiate a 30-day exclusive on one new SKU per quarter from '
            'your top-3 brands by velocity. Promote it as a "first in market" '
            'on landing pages and rotate.'
        )
        # Issue #337: exclusivity is a relationship/negotiation mechanic
        # at ~1 SKU/quarter cadence - the paired-cut directive reads as
        # overkill here. Opt out of the displaces line so a GM doesn't
        # think they need to cut a SKU to negotiate an exclusive.
        return {
            'dimension': dim,
            'title': title,
            'observation': observation,
            'action': action,
            'estimated_impact': impact,
            'severity': _severity(impact),
            'adds_skus': False,
            'card_template': 'merchandising:exclusivity',
        }
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
        'card_template': template,
    }


def _should_suppress_brand_pickup(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    home_brands: set[str | None],
) -> bool:
    """Return True if the brand-pickup branch should be suppressed.

    Suppressed when the home dispensary is over-assorted, intentionally
    Focused (narrow-and-deep), or sub-scale relative to the cohort. In all
    three cases telling the operator to add MORE brands without naming what
    to cut is wrong guidance.

    Defensive on missing data: returns False (do not suppress) when the
    cohort is empty or stats are unavailable - we can't prove any gate
    trips, so we let the brand-pickup branch run.
    """
    from api.services.scoring.extras import _brand_depth_stats

    if not cohort_menus:
        return False

    home_brand_count = len(home_brands)

    # Gate 2: over-assorted. Compute cohort median brand_count - if home is
    # already 5+ brands above the median, don't recommend MORE brands.
    cohort_brand_counts_per_menu: list[int] = []
    for m in cohort_menus:
        brands_in_menu = {p.brand for p in m.products if p.brand}
        if brands_in_menu:
            cohort_brand_counts_per_menu.append(len(brands_in_menu))
    if cohort_brand_counts_per_menu:
        from statistics import median as _median
        cohort_median_brands = _median(cohort_brand_counts_per_menu)
        if home_brand_count >= cohort_median_brands + 5:
            return True

    # Gate 3: Focused (narrow-and-deep). Per the PR 2.5 verdict, a home is
    # intentionally focused when brand_count < 30 AND median_skus_per_brand
    # >= 5. Don't recommend brand expansion to a deliberately-tight shelf.
    home_depth = _brand_depth_stats(home_menu)
    if (
        home_depth.get('brand_count', 0)
        and home_depth.get('brand_count', 0) < 30
        and home_depth.get('median_skus_per_brand', 0.0) >= 5.0
    ):
        return True

    # Gate 4: sub-scale. If the home product_count is in the cohort's bottom
    # 25th percentile by product_count, the operator likely has a working
    # capital constraint - more brands won't help; rationalization will.
    home_product_count = len(home_menu.products)
    cohort_product_counts = sorted(
        len(m.products) for m in cohort_menus if len(m.products) > 0
    )
    if cohort_product_counts:
        # 25th percentile (lower-quartile) cutoff. Sub-scale = home strictly
        # below this number, so the equal case (matching the floor) does NOT
        # suppress.
        idx = max(0, int(len(cohort_product_counts) * 0.25) - 1)
        p25_threshold = cohort_product_counts[idx]
        if home_product_count > 0 and home_product_count < p25_threshold:
            return True

    return False


def _should_suppress_missing_category(
    *,
    category: str,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> bool:
    """Return True if the breadth-card "missing category" branch should drop
    this category for the home dispensary.

    PR 5.1a (#160, #200, #201): mirrors the brand-pickup suppression shape
    plus a per-category outlier check that targets accessories specifically.

    Suppress when ANY of:
      1. Home is over-assorted (home product_count >= cohort median * 1.5).
         A 1500+ SKU store doesn't need more breadth.
      2. Home is narrow-and-deep / Focused (brand_count < 30 AND
         median_skus_per_brand >= 5). A premium-positioned shop should not
         be pushed into low-margin thin-attach categories.
      3. Category is 'accessory' AND a single cohort store accounts for
         >40% of cohort accessory SKUs. The cohort signal is dominated by
         one outlier so it doesn't represent a real market norm.

    Defensive on missing data: returns False when the cohort is empty or
    stats are unavailable - we can't prove a gate trips, so let the rec
    run.
    """
    from api.services.scoring.extras import _brand_depth_stats

    if not cohort_menus:
        return False

    # Gate 1: over-assorted. Home product_count >= cohort median * 1.5.
    cohort_product_counts = [
        len(m.products) for m in cohort_menus if len(m.products) > 0
    ]
    if cohort_product_counts:
        from statistics import median as _median
        cohort_median_products = _median(cohort_product_counts)
        if len(home_menu.products) >= cohort_median_products * 1.5:
            return True

    # Gate 2: narrow-and-deep / Focused. brand_count < 30 AND
    # median_skus_per_brand >= 5.
    home_depth = _brand_depth_stats(home_menu)
    if (
        home_depth.get('brand_count', 0)
        and home_depth.get('brand_count', 0) < 30
        and home_depth.get('median_skus_per_brand', 0.0) >= 5.0
    ):
        return True

    # Gate 3: accessory-specific outlier dominance. Pull per-cohort-menu
    # SKU counts for this category; if one menu owns >40% of total cohort
    # SKUs in the category, the cohort signal is a single-store artifact.
    if category == 'accessory':
        per_menu_skus = [
            sum(1 for p in m.products if p.category == category)
            for m in cohort_menus
        ]
        total = sum(per_menu_skus)
        if total > 0:
            max_share = max(per_menu_skus) / total
            if max_share > 0.40:
                return True

    return False


def _flower_mid_band_card(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> dict | None:
    """PR 2.4 (#179): hoist Flower 3.5g missing-mid finding into Top 3.

    Flower 3.5g is the highest-volume cannabis retail basket;
    the mid tier captures 55-65% of category unit volume. When
    the home dispensary IS operating in 3.5g flower (has SKUs in value or
    top) but has zero mid-band SKUs, that's a five-alarm finding the
    operator should see at the top of the action plan.

    The card emits with estimated_impact 5.0 so it ranks above
    typical maintain (0.5) and medium (1.5) cards and bubbles to Top 3.

    Returns None when:
      - the basket isn't applicable (cohort below sample threshold)
      - the home doesn't carry 3.5g flower at all (not_carried verdict)
      - the home has mid-band SKUs (no gap)
    """
    if not home_menu or not cohort_menus:
        return None

    # Re-use the same classifier the extras panel does so the card never
    # disagrees with what the operator sees in Quality Band Coverage.
    from api.services.scoring.extras import tier_band_coverage

    coverage = tier_band_coverage(home_menu, cohort_menus)
    flower_basket = next(
        (
            b for b in coverage['baskets']
            if b['category'] == 'flower' and b['size_label'] == '3.5g'
        ),
        None,
    )
    if flower_basket is None:
        return None
    if flower_basket['verdict'] != 'missing_mid':
        return None

    bands = flower_basket['bands']
    mid_centroid_dollars = round(bands['mid']['centroid_cents'] / 100)
    value_centroid_dollars = round(bands['value']['centroid_cents'] / 100)
    top_centroid_dollars = round(bands['top']['centroid_cents'] / 100)
    home_value = bands['value']['home_skus']
    home_top = bands['top']['home_skus']
    cohort_mid = bands['mid']['cohort_skus']

    # Suggest a target SKU count: roughly match cohort coverage, capped at
    # a sane onboarding number. Mid-tier is 55-65% of
    # volume, so even a small starter assortment moves the needle.
    target_skus = max(3, min(8, cohort_mid // max(1, len(cohort_menus))))

    title = (
        f'Add mid-tier flower 3.5g SKUs - your highest-volume basket has zero'
    )
    observation = (
        f'You carry {home_value} value-tier and {home_top} premium-tier '
        f'flower 3.5g SKUs but nothing in the mid band (around '
        f'${mid_centroid_dollars}). Cohort competitors anchor mid between '
        f'${value_centroid_dollars} and ${top_centroid_dollars}. The mid '
        f'tier captures roughly 55-65% of category unit volume on average, '
        f'so a gap here disproportionately hurts a basket that already '
        f'leads your menu by velocity.'
    )
    action = (
        f'Bring in {target_skus}-{target_skus + 2} flower 3.5g SKUs priced '
        f'within a few dollars of ${mid_centroid_dollars}. Source from '
        f'brands you already carry in adjacent sizes to keep purchasing '
        f'simple. If your assortment is intentionally barbell-positioned '
        f'(value + top only), document that and skip - otherwise treat '
        f'this as a one-week buying decision.'
    )

    impact = 5.0
    return {
        'dimension': 'merchandising',
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
        'card_template': 'merchandising:mid_band_3_5g',
    }


# Labels for the "Add mid-tier price bands" card. Pretty-printed category
# names sort the list deterministically so the card body stays stable across
# runs.
_MID_BAND_CATEGORY_LABEL: dict[str, str] = {
    'flower': 'Flower',
    'vape': 'Vape',
    'edible': 'Edible',
    'preroll': 'Pre-roll',
    'concentrate': 'Concentrate',
}


def _mid_band_card(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> dict | None:
    """PR 5.1c (#194): promote the Quality Band Coverage panel's missing-mid
    finding into the action plan.

    The 3.5g flower card is already promoted by ``_flower_mid_band_card``
    (impact 5.0) so we exclude that basket here to avoid duplication. For
    every OTHER basket with ``verdict == 'missing_mid'`` we emit a single
    merchandising card listing the affected baskets with their cohort mid
    centroids and the 55-65% mid-tier conversion stat.

    Returns None when no qualifying baskets exist.
    """
    if not home_menu or not cohort_menus:
        return None

    from api.services.scoring.extras import tier_band_coverage

    coverage = tier_band_coverage(home_menu, cohort_menus)
    affected = [
        b for b in coverage['baskets']
        if b['verdict'] == 'missing_mid'
        and not (b['category'] == 'flower' and b['size_label'] == '3.5g')
    ]
    if not affected:
        return None

    parts: list[str] = []
    for b in affected:
        cat_label = _MID_BAND_CATEGORY_LABEL.get(
            b['category'], b['category'].capitalize()
        )
        mid_dollars = round(b['bands']['mid']['centroid_cents'] / 100)
        parts.append(f'{cat_label} {b["size_label"]} (cohort mid ~${mid_dollars})')
    basket_summary = ', '.join(parts)
    count = len(affected)
    basket_word = 'basket' if count == 1 else 'baskets'

    title = 'Fill missing mid-tier price bands'
    observation = (
        f'Mid-tier price bands are missing on {count} common {basket_word}: '
        f'{basket_summary}. Mid-tier typically captures 55-65% of '
        f'category conversion; a missing mid-band loses shoppers comparing '
        f'across stores.'
    )
    # Issue #354 (M2): the action previously hardcoded "Start with Flower
    # 3.5g and Vape 1g if those are also gaps." Those baskets are not
    # necessarily missing-mid for this store. Vape 1g
    # can be over-clustered while a separate card tells the operator to THIN it,
    # so naming it as a gap-to-fill directly contradicts the report. Name
    # only the baskets whose verdict is actually missing_mid (the affected
    # list), starting with the highest-volume one.
    lead_basket = _MID_BAND_CATEGORY_LABEL.get(
        affected[0]['category'], affected[0]['category'].capitalize()
    )
    lead_label = f'{lead_basket} {affected[0]["size_label"]}'
    action = (
        "Source mid-tier SKUs that land in the cohort's mid-band centroid "
        f'for each affected basket. Start with {lead_label} - one of the '
        f'missing-mid baskets named above.'
    )

    # Mid-band coverage is structural: missing it is a
    # five-alarm assortment failure. We score it on the medium-impact band
    # (3.0) so it lands above maintain cards but doesn't crowd out the
    # 3.5g flower card (impact 5.0) when both fire.
    impact = 3.0
    return {
        'dimension': 'merchandising',
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
        'card_template': 'merchandising:mid_band_other',
    }


def _fragmented_clusters_card(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> dict | None:
    """Issue #298: promote tier-band indistinguishable clusters to a
    first-class card.

    When tier_band_coverage flags a basket as 'fragmented', the panel
    already names the clusters (price low, price high, SKU count, band)
    but operators get a generic 'Fill missing mid-tier price bands'
    rec from _mid_band_card with no list of clusters to collapse. This
    card names the worst clusters across all fragmented baskets and
    gives a target consolidation count tied to the cut-candidates panel
    (#316).

    Returns None when no basket has verdict == 'fragmented'.
    """
    if not home_menu or not cohort_menus:
        return None
    from api.services.scoring.extras import tier_band_coverage

    coverage = tier_band_coverage(home_menu, cohort_menus)
    # Surface any basket with indistinguishable clusters, even when the
    # verdict cascade ranked another failure (missing_anchor / missing_mid)
    # higher. The cluster-excess finding is real on its own and the
    # cut-candidates panel needs to name the redundant SKUs regardless
    # of the basket-level headline verdict.
    fragmented = [
        b for b in coverage.get('baskets', [])
        if b.get('indistinguishable_clusters')
    ]
    if not fragmented:
        return None

    # Surface up to three (basket, cluster) pairs ranked by cluster
    # size desc. Operators care which cluster has the most redundant
    # SKUs first.
    examples: list[tuple[dict, dict]] = []
    for basket in fragmented:
        for cluster in basket['indistinguishable_clusters']:
            examples.append((basket, cluster))
    examples.sort(key=lambda pair: -pair[1].get('sku_count', 0))
    examples = examples[:3]

    parts: list[str] = []
    total_redundant = 0
    # Issue #353: a cluster where every SKU sits at the SAME price (low == high)
    # is a single price point, not a price ladder. Rendering '$60.00-$60.00' and
    # advising 'keep the cheapest as anchor / most expensive as ceiling' is
    # nonsensical there. Track whether any cluster is single-price so the
    # action copy can branch.
    has_single_price_cluster = False
    for basket, cluster in examples:
        cat = _MID_BAND_CATEGORY_LABEL.get(
            basket['category'], basket['category'].capitalize()
        )
        lo = cluster['low_cents'] / 100
        hi = cluster['high_cents'] / 100
        n = cluster['sku_count']
        if cluster['low_cents'] == cluster['high_cents']:
            has_single_price_cluster = True
            parts.append(
                f'{cat} {basket["size_label"]}: all {n} SKUs at ${lo:.2f}'
            )
        else:
            parts.append(
                f'{cat} {basket["size_label"]}: {n} SKUs between '
                f'${lo:.2f}-${hi:.2f}'
            )
        # Anchor + ceiling stay; the middle SKUs are redundant.
        total_redundant += max(0, n - 2)
    cluster_summary = '; '.join(parts)

    title = 'Collapse indistinguishable price clusters'
    basket_count = len(fragmented)
    basket_word = 'basket' if basket_count == 1 else 'baskets'
    basket_verb = 'carries' if basket_count == 1 else 'carry'
    observation = (
        f'{basket_count} {basket_word} {basket_verb} SKUs clustered inside a '
        f'narrow price window with no quality story between them. '
        f'Worst clusters: {cluster_summary}. Shoppers reading these '
        f'side-by-side cannot tell why one costs more than another, '
        f'so the cluster reads as noise rather than a ladder.'
    )
    if has_single_price_cluster:
        # Single-price block: there is no cheapest/ceiling/middle to keep.
        # The lever is to either thin the redundant SKUs down or spread them
        # into a real value/mid/premium ladder.
        action = (
            f'Where many SKUs share one price, either thin the block to a few '
            f'standouts or re-tier it into a real ladder (a value, a mid, and '
            f'a premium price) so each SKU earns its slot. For genuinely '
            f'redundant SKUs, see the Cut Candidates panel. Target: '
            f'~{total_redundant} SKU{"s" if total_redundant != 1 else ""} '
            f'to consolidate. Owner: Buyer with GM weekly walk.'
        )
    else:
        action = (
            f'For each cluster, keep the cheapest SKU as the anchor and '
            f'the most expensive as the ceiling; cut the middle SKUs '
            f'(see the Cut Candidates panel for the full list). Target: '
            f'~{total_redundant} SKU{"s" if total_redundant != 1 else ""} '
            f'to consolidate. Owner: Buyer with GM weekly walk.'
        )
    # Impact 3.0 lands the card in action tier alongside the mid-band
    # card; both surface the same architecture failure from different
    # angles.
    impact = 3.0
    return {
        'dimension': 'merchandising',
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
        'card_template': 'merchandising:cluster_collapse',
    }


def _missing_anchor_card(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> dict | None:
    """Issue #298: when 3+ baskets show missing_anchor (no top-band SKU),
    emit a single architectural card.

    The top-band anchor is what frames the mid-
    tier story for shoppers. If three or more flagship baskets have
    no top-band SKU, the menu reads as 'all value, no aspiration' and
    the report should surface a single architectural finding rather
    than three separate per-basket cards.

    Single-basket missing_anchor sits in the deeper panel only.
    """
    if not home_menu or not cohort_menus:
        return None
    from api.services.scoring.extras import tier_band_coverage

    coverage = tier_band_coverage(home_menu, cohort_menus)
    missing_anchor = [
        b for b in coverage.get('baskets', [])
        if b.get('verdict') == 'missing_anchor'
    ]
    if len(missing_anchor) < 3:
        return None

    parts: list[str] = []
    for b in missing_anchor:
        cat = _MID_BAND_CATEGORY_LABEL.get(
            b['category'], b['category'].capitalize()
        )
        top_band = b.get('bands', {}).get('top', {})
        centroid = round((top_band.get('centroid_cents') or 0) / 100)
        parts.append(f'{cat} {b["size_label"]} (cohort top ~${centroid})')
    basket_summary = ', '.join(parts)

    title = 'Rebuild your top-shelf anchor across flagship baskets'
    observation = (
        f'{len(missing_anchor)} flagship baskets have zero SKUs in the '
        f'cohort top band: {basket_summary}. The top '
        f'anchor is what frames the mid-tier story - without it, your '
        f'menu reads as all-value with no aspiration tier and mid-tier '
        f'SKUs lose the comparison the shopper would otherwise make.'
    )
    action = (
        'Source one credible top-shelf SKU per affected basket - the '
        "category's best-in-class brand at the cohort top centroid, "
        'not a vanity addition above the band. The anchor unlocks the '
        'mid-tier story without forcing a margin cut. Owner: Buyer '
        'with GM sign-off; 6-12 week sourcing window.'
    )
    # Architectural finding sized at 4.0 so it competes with high-
    # severity cards in the trim. Three missing-anchor baskets is a
    # structural assortment problem, not a hygiene nudge.
    impact = 4.0
    return {
        'dimension': 'merchandising',
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
        'card_template': 'merchandising:anchor_rebuild',
    }


def _saturated_flower_floor_card(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    market_tier: str | None,
) -> dict | None:
    """Issue #313 / #288: saturated-market flower-floor panel.

    In CA / CO / OR wholesale flower routinely sits at or below cost.
    A home store priced below the cohort median on flower is bleeding
    gross margin while the symmetric pricing-competitiveness rubric
    treats them as 'on par with cohort'. This card surfaces the
    structural margin risk so the operator stops treating below-cohort
    flower pricing as a competitive position.

    Fires only when:
      - market_tier == 'saturated'
      - home flower price index < 95 (i.e. home is at least 5% under
        the cohort flower benchmark)

    Returns None on emerging / new markets (where below-cohort flower
    can be a deliberate share-grab against a moving median).
    """
    if (market_tier or '').lower() != 'saturated':
        return None
    home_avg = _category_avg_prices(home_menu).get('flower')
    cohort_avg = _cohort_category_avg_prices(cohort_menus).get('flower')
    if home_avg is None or cohort_avg is None or cohort_avg <= 0:
        return None
    price_index = 100.0 * home_avg / cohort_avg
    if price_index >= 95.0:
        return None
    gap_pct = round(100.0 - price_index, 1)

    title = 'Flower priced below cohort in saturated market'
    observation = (
        f'Your flower runs about {gap_pct}% under the cohort benchmark '
        f'(price index {round(price_index, 1)}). In saturated CA / CO / '
        f'OR markets wholesale flower sits at-or-below cost, so the '
        f'reported margin can mask a 280E cash loss the symmetric '
        f'pricing-competitiveness number does not capture.'
    )
    action = (
        'Pull sell-through and contribution-margin on your top-velocity '
        'flower SKUs before treating the below-cohort price as '
        'competitive positioning. If gross margin after 280E is in '
        'single digits, hold the floor at cohort parity and lean on '
        'depth + service for the share-of-basket story, not headline '
        'price. Owner: GM + Buyer.'
    )
    # Sized to land in the action plan tier when it fires; this is a
    # margin-risk finding, not a hygiene nudge.
    impact = 3.5
    return {
        'dimension': 'pricing_competitiveness',
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
    }


# Issue #318: peak -> category map for the peak-specific build-before
# card. Mirrors the buying-calendar mode copy in calendar.py.
_PEAK_CATEGORIES: dict[str, tuple[str, str, str]] = {
    # peak_name -> (category, build_window_lead_text, commit_window_text)
    '4/20': ('flower', 'flower demand spike', 'flower inventory locks 4-6 weeks pre-event'),
    '7/10': ('concentrate', 'concentrate oil-day push', 'concentrate vendor commits lock early June'),
    'Croptober': ('flower', 'fresh-harvest flower supply', 'flower buying calendar opens late September'),
    'Green Wednesday': ('edible', 'edibles gifting + holiday spike', 'edibles inventory locks 4 weeks pre-event'),
}

# The peak card only fires when the home is meaningfully under-stocked
# vs the cohort. < 70% of cohort average is the threshold below which
# 'build before peak' reads as actionable rather than nitpicking.
_PEAK_CATEGORY_RATIO_FLOOR = 0.70

# Don't fire the card when the peak is more than 12 weeks out (operator
# has time, the rec lands too early) or already past (the build window
# closed). 4-12 weeks is the sweet spot where commitment timing is
# load-bearing.
_PEAK_CARD_MAX_WEEKS = 12
_PEAK_CARD_MIN_WEEKS = 4


def _calendar_peak_category_card(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> dict | None:
    """Issue #318: calendar context category-mix-aware card.

    The generic calendar callout says 'next peak 7/10 (8 weeks out)'
    without joining to the home's category mix - a flower-heavy store
    and a concentrate-heavy store get the same generic peak. This card
    fires when the upcoming peak's category sits below 70% of cohort
    average on the home menu AND the peak is 4-12 weeks out (the
    commitment-window sweet spot).

    Returns None when no peak is in range, the home isn't under-stocked,
    or the peak doesn't map to a category we track.
    """
    if not home_menu or not cohort_menus:
        return None
    from api.services.scoring.calendar import calendar_context

    context = calendar_context(date.today(), [])
    next_peak = context.get('next_peak')
    if not isinstance(next_peak, dict):
        return None
    peak_name = next_peak.get('name')
    weeks_until = next_peak.get('weeks_until')
    if not peak_name or not isinstance(weeks_until, int):
        return None
    if not (_PEAK_CARD_MIN_WEEKS <= weeks_until <= _PEAK_CARD_MAX_WEEKS):
        return None
    peak_entry = _PEAK_CATEGORIES.get(peak_name)
    if peak_entry is None:
        return None
    category, lead_text, commit_text = peak_entry

    home_count = sum(
        1 for p in home_menu.products
        if (p.category or '').strip().lower() == category
    )
    cohort_counts: list[int] = []
    for menu in cohort_menus:
        n = sum(
            1 for p in menu.products
            if (p.category or '').strip().lower() == category
        )
        cohort_counts.append(n)
    if not cohort_counts:
        return None
    cohort_avg = sum(cohort_counts) / len(cohort_counts)
    if cohort_avg <= 0:
        return None
    ratio = home_count / cohort_avg if cohort_avg > 0 else 1.0
    if ratio >= _PEAK_CATEGORY_RATIO_FLOOR:
        return None

    home_count_pct = round(ratio * 100)
    cohort_avg_rounded = round(cohort_avg)
    title = (
        f'Build {category} depth before {peak_name} ({weeks_until} weeks out)'
    )
    observation = (
        f'{peak_name} is {weeks_until} weeks out and drives a {lead_text}. '
        f'Your {category} SKU count ({home_count}) sits at {home_count_pct}% '
        f'of the cohort average ({cohort_avg_rounded}) - the build window '
        f'closes soon: {commit_text}.'
    )
    action = (
        f'Pull your top-velocity {category} vendor list this week and place '
        f'commit orders by the end of the build window. If the cohort '
        f'average is unrealistic for your store format, document the '
        f'decision and skip the peak rather than chase a half-built '
        f'assortment into the spike.'
    )
    # Impact 3.5: peak-aware cards sit between hygiene and headline
    # findings. Timing matters but the rec is contextual, not a
    # structural rubric gap.
    impact = 3.5
    return {
        'dimension': 'catalog_breadth',
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
    }


# Issue #354 (H1): brand-concentration band thresholds, kept in sync with
# extras._brand_concentration_risk_band (25 / 35 / 50). Duplicated here so the
# card can re-band a row against the full-category denominator without
# importing the private extras helper.
_BRAND_CONCENTRATION_HIGH_PCT = 35.0
_BRAND_CONCENTRATION_CRITICAL_PCT = 50.0


def _brand_concentration_band_for_share(share_pct: float) -> str:
    """Return 'watch' | 'high' | 'critical' for a category share %."""
    if share_pct >= _BRAND_CONCENTRATION_CRITICAL_PCT:
        return 'critical'
    if share_pct >= _BRAND_CONCENTRATION_HIGH_PCT:
        return 'high'
    return 'watch'


def _brand_concentration_cards(
    *,
    home_menu: NormalizedMenu,
    positioning_chassis: dict[str, Any] | None = None,
) -> list[dict]:
    """Issue #287: emit an action card per high / critical brand-
    concentration row.

    The extras panel (extras.brand_concentration) was already computing
    risk_band per (category, brand) at the 25% / 35% / 50% bands, but
    the finding lived deep in the report. Operators reading the action
    plan missed one of the highest-leverage Buyer findings - a single
    vendor owning >= 35% of a category is a balance-sheet risk the
    headline brand-pickup card never named.

    One card per high / critical row, sorted by share desc so the most
    concentrated category gets the lead spot when the top-7 trim
    decides between them. Watch-band rows (25-35%) stay in the extras
    panel only - they're worth tracking but not worth a card slot.

    Impact sized 3.0 (high) / 4.0 (critical) so these cards compete
    fairly with pricing / breadth recommendations in the trim step.

    Issue #328: when ``positioning_chassis`` is brand_house, suppress
    all concentration cards. Banner chains run deliberately narrow
    assortments - concentration in banner categories IS the strategy,
    and "diversify the brand mix" inverts the banner contract. The
    rows stay in extras.brand_concentration for transparency.
    """
    chassis = positioning_chassis or {}
    if chassis.get('chassis') == 'brand_house':
        return []

    from api.services.scoring.extras import brand_concentration

    bc = brand_concentration(home_menu)
    rows = bc.get('rows') or []

    # Issue #354 (H1): the extras panel computes category_sku_count over
    # BRANDED SKUs only (it skips products with no brand when bucketing the
    # category total). On a store with a low branded ratio that understates
    # the denominator and overstates concentration ~2x: a
    # category can read as half its size here compared with
    # everywhere else in the report. Recompute the denominator over ALL
    # products in the category (branded + unbranded) so the share, band, and
    # card floor all agree with category_breadth / catalog_breadth.
    full_category_totals: dict[str, int] = {}
    for p in home_menu.products:
        if p.category:
            full_category_totals[p.category] = (
                full_category_totals.get(p.category, 0) + 1
            )

    cards: list[dict] = []
    # Issue #334: card-emission floor is independent from the extras-
    # panel floor. A 13-SKU edible category with one supplier at 8 SKUs
    # is not a balance-sheet risk - it's noise. The transparency rows
    # stay in extras.brand_concentration; only sufficiently-large
    # categories get a first-class action card. Set at 20 SKUs so
    # statistical noise (one supplier shifting by 1-2 SKUs) can't trip
    # a card.
    #
    # Issue #354 (H1): every threshold below (band, share, floor) runs
    # against the full-category denominator so a 60%-of-branded but
    # 20%-of-category concentration drops out instead of firing a card.
    rescored: list[dict[str, Any]] = []
    for r in rows:
        category = r.get('category') or 'category'
        skus = int(r.get('sku_count') or 0)
        full_total = full_category_totals.get(
            category, int(r.get('category_sku_count') or 0)
        )
        if full_total <= 0:
            continue
        share_full = skus / full_total * 100.0
        band_full = _brand_concentration_band_for_share(share_full)
        rescored.append({
            **r,
            'category_sku_count': full_total,
            'share_pct': round(share_full, 1),
            'risk_band': band_full,
        })

    relevant = sorted(
        (
            r for r in rescored
            if r.get('risk_band') in ('high', 'critical')
            and int(r.get('category_sku_count') or 0) >= _BRAND_CONCENTRATION_CARD_FLOOR
        ),
        key=lambda r: -float(r.get('share_pct') or 0),
    )
    for row in relevant:
        category = row.get('category') or 'category'
        brand = row.get('brand') or 'a single brand'
        share = float(row.get('share_pct') or 0)
        skus = int(row.get('sku_count') or 0)
        total = int(row.get('category_sku_count') or 0)
        band = row.get('risk_band')
        impact = 4.0 if band == 'critical' else 3.0
        if band == 'critical':
            severity_phrase = (
                f'is a single-point balance-sheet risk - if {brand} '
                f'has a supply hiccup or shifts terms, the category goes '
                f'dark.'
            )
        else:
            severity_phrase = (
                f'is high enough for a vendor-'
                f'diversification conversation. Stay below 35% to keep '
                f'the category resilient.'
            )
        title = (
            f'Diversify {category} brand mix - {brand} carries '
            f'{share:.0f}% of SKUs'
        )
        observation = (
            f'{brand} owns {skus} of your {total} {category} SKUs '
            f'({share:.0f}%). {share:.0f}% concentration {severity_phrase}'
        )
        action = (
            f'Identify 2-3 secondary brands you could load up in '
            f'{category} (start with brands the cohort carries you do '
            f'not - the brand-pickup card lists candidates). Pilot a '
            f'paired SKU cut against the {brand} tail per the "fund every '
            f'add with a cut" rule so total SKU count stays flat. Target: '
            f'pull {brand} share under 35% in 60-90 days. Owner: Buyer '
            f'with GM sign-off.'
        )
        cards.append({
            'dimension': 'merchandising',
            'title': title,
            'observation': observation,
            'action': action,
            'estimated_impact': impact,
            'severity': _severity(impact),
        })
    return cards


def _compliance_card(*, home_menu, cohort_menus, home_dim_normalized,
                     cohort_dim_scores, target_dim_lookup, **_) -> dict | None:
    """Disclosure hygiene: THC% on the categories where it applies, COA hints.

    PR 2.6 (#158, #225, #246): the THC% denominator is now category-aware -
    edibles, beverages, tinctures, topicals, accessories, and plants do not
    disclose THC as a percentage, so we don't count them as gaps. When zero
    relevant SKUs are missing THC%, the card pivots to the COA-link upsell
    instead of being suppressed (still a real disclosure-hygiene lever).
    The dimension was renamed to "disclosure hygiene" in user-facing copy
    because real compliance posture (Metrc, agent cards, SOPs) is much
    bigger than what this rubric measures.
    """
    from api.services.scoring.dimensions.compliance_signals import (
        _is_thc_pct_category,
    )

    dim = 'compliance_signals'
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))
    products = list(home_menu.products)
    total = len(products)
    if total == 0:
        return None

    thc_relevant = [p for p in products if _is_thc_pct_category(p.category)]
    relevant_total = len(thc_relevant)
    missing_thc_skus = [p for p in thc_relevant if p.thc_pct is None]
    missing_thc = len(missing_thc_skus)
    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT

    if missing_thc > 0:
        pct = round(100 * missing_thc / relevant_total) if relevant_total else 0
        title = f'Disclose THC% on {missing_thc} flower / vape / concentrate SKUs'
        observation = (
            f'{pct}% of your THC%-relevant products (flower, pre-roll, vape, '
            f'concentrate) do not surface a THC%. Shoppers comparing potency '
            f'across stores filter aggressively on this. Edibles, beverages, '
            f'and tinctures use mg-per-serving instead and are not counted.'
        )
        examples = _format_examples(missing_thc_skus, missing_thc)
        if examples:
            observation = f'{observation} {examples}'
        action = (
            'Pull THC% from the manufacturer COA into your POS and let it sync '
            'into the menu for flower, pre-roll, vape, and concentrate SKUs. '
            'For house flower, run lab tests and post the result. This is '
            'the highest-leverage disclosure-hygiene fix.'
        )
    else:
        title = 'Surface COA links to widen your disclosure-hygiene lead'
        observation = (
            f'Every flower, pre-roll, vape, and concentrate SKU on your menu '
            f'discloses THC%. Adding a COA link per SKU (certificate of '
            f'analysis PDF) is the next disclosure signal shoppers and '
            f'regulators look for - few competitors have it.'
        )
        action = (
            'Upload manufacturer-supplied COAs to your menu CDN and link from '
            'the PDP. Flower + concentrate first; vape and edibles next. Add '
            'a "View lab results" CTA below the price.'
        )
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
    }


def _freshness_card(*, home_menu, cohort_menus, home_dim_normalized,
                    cohort_dim_scores, target_dim_lookup, **_) -> dict | None:
    """Menu freshness / out-of-stock hygiene."""
    dim = 'freshness_activity'
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))
    products = list(home_menu.products)
    total = len(products)
    if total == 0:
        return None
    # Issue #165: don't surface a "tighten cadence" recommendation when
    # the operator already has perfect underlying subscores. The home
    # can't act on it and the +0.5 maintain impact is misleading.
    target = target_dim_lookup.get(dim)
    if target is not None:
        recency_sub = target.evidence.get('recency_score')
        instock_sub = target.evidence.get('instock_score')
        if (
            isinstance(recency_sub, (int, float))
            and isinstance(instock_sub, (int, float))
            and recency_sub >= 90
            and instock_sub >= 90
        ):
            return None
    out_of_stock = sum(1 for p in products if p.in_stock is False)
    out_pct = (100 * out_of_stock / total) if total else 0
    last_update = home_menu.last_menu_update_at
    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT
    # Issue #291: when the dimension flagged the in-stock signal as
    # structurally unavailable (every cohort menu reports 100% in-stock,
    # the default-value signature), don't push the 'Hide out-of-stock
    # SKUs' or 'set a stock-out alert' branches. Those recommendations
    # imply real OOS data we don't have - they read as actionable
    # guidance against a phantom problem.
    instock_unavailable = False
    if target is not None:
        instock_unavailable = bool(
            target.evidence.get('instock_signal_unavailable')
        )

    # PR 5.4 (#236): gate the "tighten publish cadence to hourly" rec when
    # the home is already at or near the cohort top on freshness. The +0.5 lift is
    # mechanical (assumes the rubric ceiling moves) and misleads operators
    # who have no real headroom left. When suppressed, fall through to the
    # generic maintain-freshness card with _MAINTAIN_IMPACT so the finding
    # still surfaces in background hygiene.
    cohort_freshness_scores = cohort_dim_scores.get(dim, [])
    cohort_top_score = max(cohort_freshness_scores) if cohort_freshness_scores else None
    publish_cadence_suppressed = (
        cohort_top_score is not None and home_score >= cohort_top_score - 2
    )

    if out_of_stock >= max(1, total * 0.05) and not instock_unavailable:
        pct = round(out_pct)
        title = f'Hide {out_of_stock} out-of-stock SKUs from the live menu'
        observation = (
            f'{pct}% of your visible products are flagged out of stock. '
            f'Stale listings push shoppers to search for alternatives '
            f'on competitor sites.'
        )
        action = (
            'Set your POS to auto-hide zero-quantity SKUs from the published '
            'menu. Republish nightly so the menu reflects this morning\'s '
            'inventory, not last week\'s.'
        )
    elif last_update is None:
        # Nobody can judge freshness without a date, and a menu CSV has none.
        return None
    elif publish_cadence_suppressed:
        # PR 5.4 (#236): home is at/near cohort top on freshness. Tightening cadence further
        # offers no real headroom - swap in the generic maintain-freshness
        # card so the finding still surfaces in background hygiene.
        title = 'Maintain menu freshness as you scale assortment'
        observation = (
            'Your menu sync and in-stock signals are healthy and you sit at '
            'or near the cohort top on freshness. Risk is regression as the '
            'assortment expands or staff rotates.'
        )
        action = (
            'Keep the existing publish cadence and stock-out auto-hide. Run '
            'a monthly check that the live menu still exposes a freshness '
            'timestamp and that new SKUs onboard with valid in-stock flags.'
        )
        impact = _MAINTAIN_IMPACT
    else:
        title = 'Tighten menu publish cadence to hourly during open hours'
        observation = (
            f'Inventory is in stock and the menu publishes regularly. Cohort '
            f'leaders publish hourly during open hours - moving from once or '
            f'twice a day to hourly compounds the freshness signal.'
        )
        action = (
            'Set your POS publish job to fire on a 60-minute cron during open '
            'hours. Verify the menu page exposes the timestamp visibly so '
            'shoppers can see it.'
        )
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
    }


def _pricing_card(*, home_menu, cohort_menus, home_dim_normalized,
                  cohort_dim_scores, target_dim_lookup,
                  market_tier: str | None = None,
                  positioning_chassis: dict[str, Any] | None = None,
                  **_) -> dict | None:
    """Price positioning - flag categories where home is materially above cohort median.

    PR 4.1 (#156): when ``market_tier`` is one of the named tiers, append
    a tier-aware caveat. The base copy assumes a mature market; in
    saturated, emerging, or new markets the median itself is moving
    or the floors matter more than median chase, and the action copy
    should reflect that.

    PR 5.1d (#219): when ``positioning_chassis`` is Premium and the home
    is over-priced, prepend a chassis-aware caveat that defends the
    price as part of the brand promise. Operators reading
    "you're 22% above cohort on flower" inside a Premium chassis need
    to know the report knows the chassis - otherwise the rec fires for
    "someone else's store." The Value/Volume case already routes through
    the under-priced branch's PR 1.4 caveat.
    """
    dim = 'pricing_competitiveness'
    tier = (market_tier or 'unknown').lower()
    chassis_slug = (
        (positioning_chassis or {}).get('chassis')
        if isinstance(positioning_chassis, dict) else None
    )
    home_score = home_dim_normalized.get(dim, 0)
    gap = _gap_to_top_quartile(home_score, cohort_dim_scores.get(dim, []))

    home_by_cat = _category_avg_prices(home_menu)
    cohort_by_cat = _cohort_category_avg_prices(cohort_menus)
    over_priced: list[tuple[str, float]] = []
    under_priced: list[tuple[str, float]] = []
    for cat, home_avg in home_by_cat.items():
        cohort_avg = cohort_by_cat.get(cat)
        if not cohort_avg or cohort_avg <= 0:
            continue
        delta_pct = (home_avg - cohort_avg) / cohort_avg
        if delta_pct > 0.15:
            over_priced.append((cat, delta_pct))
        elif delta_pct < -0.15:
            under_priced.append((cat, delta_pct))
    impact = _impact(gap) if gap >= 1 else _MAINTAIN_IMPACT

    if over_priced:
        over_priced.sort(key=lambda kv: -kv[1])
        # Iter 35: when home is over-priced in 3+ categories, lead with the
        # systemic story instead of cherry-picking the worst single category.
        # Operators reading "you are over-market on flower, vape, and edibles"
        # get a different action than "fix flower" - they audit pricing strategy.
        # Iter Wave-4 (#100): title must be a verb-led action. Status statements
        # ('You're above market...') belong in the observation, not the title.
        if len(over_priced) >= 3:
            # PR 5.1b (#161, #163, #193): the prior blanket '±10% of median'
            # recommendation collapsed the 3-component pricing
            # system (cost-plus floor / competitive / value) into one move
            # and violated the load-bearing 'Stars never get repriced down'
            # rule. The rewrite segments the action by SKU role and flags
            # small-sample categories as low-confidence.
            home_cat_sku_counts: dict[str, int] = {}
            for p in home_menu.products:
                if p.category:
                    home_cat_sku_counts[p.category] = (
                        home_cat_sku_counts.get(p.category, 0) + 1
                    )
            small_sample_threshold = 5
            cat_parts: list[str] = []
            for c, p in over_priced[:5]:
                n = home_cat_sku_counts.get(c, 0)
                if n < small_sample_threshold:
                    cat_parts.append(
                        f'{c} ({round(p * 100)}%, small sample, low confidence)'
                    )
                else:
                    cat_parts.append(f'{c} ({round(p * 100)}%)')
            cat_summary = ', '.join(cat_parts)
            avg_over = sum(p for _, p in over_priced) / len(over_priced)
            title = 'Run a category-by-category price audit'
            observation = (
                f"You're above market in {len(over_priced)} of "
                f'{len(home_by_cat)} categories. Pricing sits '
                f'{round(avg_over * 100)}% above the cohort median on '
                f'average. Categories: {cat_summary}. This is a systemic '
                f'pricing strategy gap, not a single-SKU issue. Pricing is '
                f'a 3-component system (cost-plus floor, competitive, '
                f'value), not a single decision.'
            )
            action = (
                'For each over-market category, classify your top-20 SKUs '
                'by velocity into three buckets and act differently in '
                'each: (1) commodity-floor SKUs (high-velocity flower, '
                'value vapes, accessories) - defend the cost-plus floor, '
                'do not chase the median below it; (2) competitive '
                'mid-tier SKUs (branded mid-shelf flower, distillate '
                'carts, mainstream edibles) - target the cohort median '
                'within roughly 10%; (3) value / craft SKUs (premium '
                'flower, solventless, live rosin, craft drops) - leave '
                'these alone, stars do not get repriced down. Categories '
                'flagged small-sample need a manual sell-through check '
                'before any move - the cohort comparison is not reliable '
                'on fewer than 5 home SKUs.'
            )
        else:
            cat, pct_over = over_priced[0]
            title = f'Review {cat} pricing - {round(pct_over * 100)}% above cohort median'
            observation = (
                f"You're {round(pct_over * 100)}% above market on {cat}. "
                f'Average {cat} price on your menu sits {round(pct_over * 100)}% '
                f'above nearby competitors. Shoppers using price filters skip '
                f'listings this far above the median.'
            )
            action = (
                f'Pull a 30-day {cat} sell-through report. If velocity is on '
                f'plan, this premium may be intentional positioning - leave it '
                f'alone. If velocity lags, identify slow movers individually '
                f'before any blanket markdown - your highest-margin SKUs may be '
                f'the ones holding the line. Avoid pricing down your top GMROI '
                f'SKUs.'
            )
    elif under_priced:
        # Iter 34: under-priced is a margin opportunity, not a problem - flag it.
        # PR 1.4 (#178): the gap may be deliberate value-position chassis, not
        # an oversight. Lead with the question, not an assertion of margin loss.
        under_priced.sort(key=lambda kv: kv[1])
        cat, pct_under = under_priced[0]
        title = (
            f'{cat} priced {round(abs(pct_under) * 100)}% below cohort - '
            f'intentional or oversight?'
        )
        observation = (
            f'Your {cat} prices sit {round(abs(pct_under) * 100)}% below the '
            f'cohort. If this is a deliberate value-position chassis, leave '
            f'it - the price is the brand promise. If not intentional, and '
            f'sell-through is healthy, you may be leaving margin on the '
            f'table - a small lift may not move conversion.'
        )
        # PR 5.1a (#187, #216): an A/B price test needs at least 3 SKUs in
        # the category to split control vs treatment meaningfully. Below
        # that, swap in the sell-through audit recommendation. When the
        # test IS viable, extend the hold from 2 weeks to 4 weeks, a
        # full velocity cycle.
        home_cat_sku_count = sum(
            1 for p in home_menu.products if p.category == cat
        )
        if home_cat_sku_count < 3:
            sku_word = 'SKU' if home_cat_sku_count == 1 else 'SKUs'
            action = (
                f'With only {home_cat_sku_count} {sku_word} in this category, '
                f'an A/B test is not statistically meaningful. Pull a 30-day '
                f'sell-through report instead - if velocity is healthy at the '
                f'current price, the category is working. Revisit when '
                f'assortment depth supports a real test.'
            )
        else:
            action = (
                f'If you want to test the ceiling, A/B a 5-8% price lift on '
                f'top-velocity {cat} SKUs for four weeks. Watch '
                f'units-per-basket and total revenue, not unit price alone.'
            )
    else:
        title = 'Hold pricing within ±10% of cohort median'
        observation = (
            'Your category averages sit within 15% of the cohort median across '
            'the board. Pricing is a conversion lever, not a one-time fix - '
            'monthly cohort comparison keeps you in the sweet spot.'
        )
        action = (
            'Schedule a monthly cohort price review. Move SKUs that drift '
            '20%+ above market down, lift SKUs that drift 20%+ below if '
            'velocity supports it.'
        )
    # PR 5.1d (#219): Premium chassis caveat for over-priced rec. The
    # base copy reads the gap as a problem; for a Premium chassis the
    # price is a deliberate brand promise. Surface that lens BEFORE the
    # tier caveat so the operator sees the chassis acknowledgment first.
    if over_priced and chassis_slug == 'premium':
        action += (
            ' Premium positioning is intentional - defending the price '
            'holds the brand promise. Cut the velocity lag SKUs, do not '
            'broadly chase the median down.'
        )
    # PR 4.1 (#156): tier-aware caveat. The base advice assumes a mature
    # market where the cohort median is a stable target. In saturated
    # markets the floor matters more than median chase; in emerging/new
    # markets the median itself is moving as supply expands.
    if tier in ('emerging', 'new'):
        action += (
            " Note: in emerging markets the cohort median itself is moving "
            "as supply expands. Aim for the trajectory, not today's number."
        )
    elif tier == 'saturated':
        action += (
            ' Note: in saturated markets, dropping further into the median '
            'can erode margin without recovering volume. Floors matter more '
            'than median chase.'
        )
    return {
        'dimension': dim,
        'title': title,
        'observation': observation,
        'action': action,
        'estimated_impact': impact,
        'severity': _severity(impact),
    }


def _median(values: list[int]) -> float | None:
    """Plain median for an int-cents list. Returns None on empty input."""
    if not values:
        return None
    sorted_vals = sorted(values)
    n = len(sorted_vals)
    mid = n // 2
    if n % 2 == 1:
        return float(sorted_vals[mid])
    return (sorted_vals[mid - 1] + sorted_vals[mid]) / 2.0


def _category_avg_prices(menu: NormalizedMenu) -> dict[str, float]:
    """Per-category median price for the home menu.

    Issue #304: was IQR-winsorized mean (#104). A review flagged
    that the action-plan card said "X% above cohort median" while the
    underlying calc was a mean-of-means, and price_index in the report
    payload used yet a third method (raw arithmetic mean). One canonical
    method everywhere - per-store median - keeps the copy honest and
    matches what `price_index.category` renders.
    """
    by_cat: dict[str, list[int]] = {}
    for p in menu.products:
        if p.price_cents and p.category:
            by_cat.setdefault(p.category, []).append(p.price_cents)
    out: dict[str, float] = {}
    for cat, prices in by_cat.items():
        m = _median(prices)
        if m is not None:
            out[cat] = m
    return out


def _cohort_category_avg_prices(menus: list[NormalizedMenu]) -> dict[str, float]:
    """Median-of-medians per-category price across cohort menus.

    Issue #304: each cohort store contributes its own per-category
    median; we take the median across those store-medians. A 1500-SKU
    chain doesn't get to drown out a 50-SKU independent. Replaces the
    prior mean-of-means roll-up that introduced sample-size bias.
    """
    per_store_medians: dict[str, list[float]] = {}
    for m in menus:
        store_medians = _category_avg_prices(m)
        for cat, val in store_medians.items():
            per_store_medians.setdefault(cat, []).append(val)
    out: dict[str, float] = {}
    for cat, vals in per_store_medians.items():
        sorted_vals = sorted(vals)
        n = len(sorted_vals)
        if n == 0:
            continue
        mid = n // 2
        if n % 2 == 1:
            out[cat] = sorted_vals[mid]
        else:
            out[cat] = (sorted_vals[mid - 1] + sorted_vals[mid]) / 2.0
    return out


# ---------------------------------------------------------------------------
# Bench-absorption (PR 5.1d, issue #234)
# ---------------------------------------------------------------------------

# Issue #314: per-dimension focused-work hour budgets. The previous
# table assumed "1 week duration = 10 focused-work hours", which
# rolled calendar wait time (e.g., a 30-day sell-through window on a
# pricing audit) into the Workload Reality Check. Operators inflated
# their capacity planning against the wrong number.
#
# The new convention: this dict captures ONLY analyst / operator
# focused-work hours. Calendar wait time for data (sell-through
# windows, vendor lead times, COA pipelines) is represented separately
# on each card via ``data_window_days`` so the Workload Reality Check
# sums focused work and the checkpoint section surfaces calendar
# windows. Numbers reflect single-store GM bandwidth, not analyst
# time at scale.
_EFFORT_LABEL_HOURS: dict[str, int] = {
    '1 week': 5,            # most '1 week' cards (e.g. pricing audit)
                            # are 1-2 hours of decision work plus a
                            # multi-day data window
    '1-2 weeks': 10,        # metadata / polish cleanup is real typing
                            # labor, sized at ~10h
    '2-4 weeks': 20,        # content writing labor (descriptions etc.)
                            # is ~5h/week sustained
    '4-8 weeks': 25,        # merchandising / brand-pickup: most of the
                            # window is vendor lead time and PO cycles
    '4-12 weeks': 35,       # catalog breadth: a few PO cycles plus
                            # onboarding labor; calendar is long but
                            # the desk hours stay modest
    'recurring (weekly)': 10,  # ~1h/week sustained over first quarter
                               # to establish cadence; not a one-time
                               # 20-hour spike
}

# Issue #314: calendar wait time per duration label, in days. Surfaces
# alongside analyst_hours on the card so the operator knows when to
# expect the signal back (a 30-day sell-through on a pricing audit
# means "act after the window", not "spend 30 days at the desk"). The
# Workload Reality Check NEVER sums these values; calendar wait is a
# checkpoint concept, not a labor concept.
_EFFORT_LABEL_DATA_WINDOW_DAYS: dict[str, int] = {
    '1 week': 7,
    '1-2 weeks': 10,
    '2-4 weeks': 21,
    '4-8 weeks': 42,
    '4-12 weeks': 56,
    'recurring (weekly)': 0,   # cadence work has no single window
}

# Fallback per-dimension effort label - used when a card doesn't carry
# an explicit ``effort_label``. Matches EFFORT_BY_DIM.duration on the
# frontend so the bench-absorption math is consistent with what the
# operator sees on each card.
_EFFORT_BY_DIM: dict[str, str] = {
    'metadata_completeness': '1-2 weeks',
    'content_quality': '2-4 weeks',
    'pricing_competitiveness': '1 week',
    'polish_hygiene': '1-2 weeks',
    'catalog_breadth': '4-12 weeks',
    'freshness_activity': 'recurring (weekly)',
    'merchandising': '4-8 weeks',
    'compliance_signals': '1-2 weeks',
}

# Issue #310: per-dimension moves/protects/proof-number lookup.
# Moves: X / Protects: Y / Proof number Z is the format for any
# operator-level action. Without it, action
# cards read "improve disclosure hygiene" and managers can't
# decompose to a delegatable task. Each dimension names:
#   - moves_kpi: the primary metric the action lifts
#   - protects_kpi: the paired guardrail that must NOT regress
#   - proof_number: a week-1 leading indicator the operator can
#     check to know the action is working
class _KpiTriad(TypedDict):
    moves_kpi: str
    protects_kpi: str
    proof_number: str


_KPI_BY_DIM: dict[str, _KpiTriad] = {
    'metadata_completeness': {
        'moves_kpi': 'add-to-cart rate on incomplete SKUs',
        'protects_kpi': 'menu publish cadence (no slowdown)',
        'proof_number': '90% of new SKUs ship with size + brand by end of week 1',
    },
    'content_quality': {
        'moves_kpi': 'avg session duration on PDPs',
        'protects_kpi': 'merchandising voice consistency across categories',
        'proof_number': '50 newly-written descriptions live by end of week 2',
    },
    'pricing_competitiveness': {
        'moves_kpi': 'gross margin % on the audited category',
        'protects_kpi': 'top-velocity SKU sell-through (no markdown panic)',
        'proof_number': 'price audit on top-20 SKUs complete by end of week 1',
    },
    'polish_hygiene': {
        'moves_kpi': 'click-through on cards with real photos',
        'protects_kpi': 'time-to-publish for new SKUs',
        'proof_number': '20+ placeholder images replaced by end of week 1',
    },
    'catalog_breadth': {
        'moves_kpi': 'units-per-basket (basket-builder lift)',
        'protects_kpi': 'inventory days-on-hand on new categories',
        'proof_number': 'first PO placed against the new category by end of week 2',
    },
    'freshness_activity': {
        'moves_kpi': 'menu freshness score on the cohort leaderboard',
        'protects_kpi': 'in-stock rate on top-velocity SKUs',
        'proof_number': 'live POS-to-menu sync verified by end of week 1',
    },
    'merchandising': {
        'moves_kpi': 'attach rate on featured SKUs',
        'protects_kpi': 'price-band balance (no all-premium drift)',
        'proof_number': 'top-shelf anchor live in 3+ flagship baskets by end of week 2',
    },
    'compliance_signals': {
        'moves_kpi': 'THC% + COA coverage on flower / vape / concentrate',
        'protects_kpi': 'new-SKU publish queue (no backlog growth)',
        'proof_number': '80%+ of THC-relevant SKUs disclose THC% by end of week 1',
    },
}


# Issue #335: per-card-template KPI / proof overrides. The dimension-
# default landed the same line on every card under that dimension, so
# 5 of 7 merchandising cards on one report shared a top-shelf anchor
# proof when only the anchor card was actually anchoring. The GM reads
# proof_number as "this is the bar I'm hitting next Monday" - the
# wrong bar reads as a templating failure, not a tailored rec.
#
# Each card declares ``card_template`` and _annotate_with_kpis prefers
# the per-template triad before the dimension default. The dimension
# triad still ships as the catch-all so unbranded cards keep working.
_KPI_BY_TEMPLATE: dict[str, _KpiTriad] = {
    # Merchandising templates - the brand-pickup, exclusivity,
    # banner-depth, cluster-collapse, anchor-rebuild, and mid-band
    # cards each hit a different lever and deserve their own proof.
    'merchandising:brand_pickup': {
        'moves_kpi': 'brand-loyal shopper conversion on missing brands',
        'protects_kpi': 'paired SKU cut shipped 1:1 with the add',
        'proof_number': (
            'one-SKU pilot live on every new brand by end of week 4'
        ),
    },
    'merchandising:exclusivity': {
        'moves_kpi': 'destination-shopper traffic on the exclusive SKU',
        'protects_kpi': 'top-3 brand relationships (no vendor friction)',
        'proof_number': (
            'one 30-day exclusive signed with a top-3 brand by end of '
            'quarter'
        ),
    },
    'merchandising:banner_depth': {
        'moves_kpi': 'in-banner SKU coverage % against the latest catalogue',
        'protects_kpi': 'banner voice (no non-banner brand picks dilute)',
        'proof_number': (
            'banner SKU coverage audit complete + top-velocity gaps '
            'sourced by end of week 2'
        ),
    },
    'merchandising:cluster_collapse': {
        'moves_kpi': 'price-ladder readability (anchor + ceiling stand alone)',
        'protects_kpi': 'velocity on the surviving anchor + ceiling SKUs',
        'proof_number': (
            'redundant SKUs in the worst cluster delisted by end of '
            'week 2'
        ),
    },
    'merchandising:anchor_rebuild': {
        'moves_kpi': 'mid-tier attach rate with a top-shelf anchor in place',
        'protects_kpi': 'value-tier sell-through (no all-premium drift)',
        'proof_number': (
            'top-shelf anchor live in 3+ flagship baskets by end of week 2'
        ),
    },
    'merchandising:mid_band_3_5g': {
        'moves_kpi': 'flower 3.5g category share-of-basket',
        'protects_kpi': 'top-tier + value-tier sell-through during fill',
        'proof_number': (
            'mid-tier flower 3.5g SKUs live in the highest-volume basket '
            'by end of week 2'
        ),
    },
    'merchandising:mid_band_other': {
        'moves_kpi': 'mid-tier basket share across affected baskets',
        'protects_kpi': 'top-tier + value-tier sell-through during fill',
        'proof_number': (
            'first PO placed on mid-band SKUs in the worst basket by '
            'end of week 2'
        ),
    },
    # Catalog breadth templates - the brand-pickup / category-pickup
    # paths share a dimension but lever very different proofs.
    'catalog_breadth:category_pickup': {
        'moves_kpi': 'units-per-basket on the new category',
        'protects_kpi': 'core-category in-stock during onboarding',
        'proof_number': 'first PO placed on the new category by end of week 2',
    },
    # Content + polish templates - proof scales with the scoped target
    # from issue #336 so the bar matches the size of the rec.
    'content_quality:rewrite_top_scoped': {
        'moves_kpi': 'avg session duration on PDPs with rewritten copy',
        'protects_kpi': 'merchandising voice consistency across categories',
        'proof_number': (
            'top-30 SKU descriptions live with strain + effect + flavor '
            'by end of week 2'
        ),
    },
    'content_quality:maintain_lengthen': {
        'moves_kpi': 'PDP bounce rate on the top movers',
        'protects_kpi': 'merchandising voice consistency across categories',
        'proof_number': (
            'top-50 SKU descriptions rewritten to 80+ chars by end of '
            'week 4'
        ),
    },
    'polish_hygiene:image_replace': {
        'moves_kpi': 'click-through on cards with real photos',
        'protects_kpi': 'time-to-publish for new SKUs',
        'proof_number': '20+ placeholder images replaced by end of week 1',
    },
    'polish_hygiene:image_audit': {
        'moves_kpi': 'placeholder-image regression rate on new SKUs',
        'protects_kpi': 'time-to-publish for new SKUs',
        'proof_number': (
            'save-time validator deployed + monthly CDN diff scheduled '
            'by end of week 2'
        ),
    },
}


# Issue #309: dimensions whose action involves adding SKUs / brands /
# categories. Each card emitted under one of these dimensions gets a
# `displaces` field so the operator sees the cut discipline next to
# the add. Quality / hygiene dimensions (metadata, content, polish,
# compliance, pricing, freshness) describe edits to existing SKUs and
# carry no displaces line.
_ADD_SKU_DIMENSIONS: frozenset[str] = frozenset({
    'merchandising',
    'catalog_breadth',
})

# Words in the action body that signal a cut already lives in the
# rec. We don't double-stamp a displaces line on cards that already
# name a cut (the merchandising brand-pickup card embeds 'fund every
# add with a cut' directly, so a second 'Fund with...' line would
# read as a duplicate).
_CUT_LANGUAGE_HINTS = (
    'fund every add with a cut',
    'fund with a paired',
    'paired sku cut',
    'paired cut',
    'cut to fund',
    'cut the middle skus',
    'see the cut candidates',
)


def _action_already_names_cut(card: dict[str, Any]) -> bool:
    """Issue #309: return True when the card's action body already
    references the cut discipline so we don't append a duplicate
    displaces line.
    """
    haystack = (card.get('action') or '').lower()
    if not haystack:
        return False
    return any(hint in haystack for hint in _CUT_LANGUAGE_HINTS)


def _default_displaces_copy() -> str:
    """Issue #309: default displaces copy. Names the 1:1 SKU-count
    target and points to the Cut Candidates panel so the operator
    can source the cut without leaving the report.
    """
    return (
        'Fund with a paired SKU cut from the existing tail - target '
        '1:1 SKU count. See the Cut Candidates panel for the specific '
        'SKUs scored for removal (indistinguishable clusters, sub-floor '
        'price outliers, orphan-brand tails).'
    )


def _annotate_with_kpis(card: dict[str, Any]) -> dict[str, Any]:
    """Issue #310 / #314 / #309: inject moves/protects/proof_number,
    the analyst_hours and data_window_days split, and (where applicable)
    a `displaces` line that names the cut discipline operators must
    pair with every add-SKU rec.

    moves/protects/proof_number power the two-liner on
    the card header. analyst_hours + data_window_days replace the
    single ambiguous duration label so the Workload Reality Check sums
    focused work only, and the checkpoint section can render the
    calendar wait separately. Cards from dimensions not in _KPI_BY_DIM
    still get the effort split (so the workload math stays consistent)
    but skip the KPI triad.

    Issue #309: `displaces` only attaches to add-SKU dimensions
    (merchandising / catalog_breadth) AND only when the card's action
    doesn't already name the cut. Quality / hygiene cards (metadata,
    polish, etc.) describe edits to existing SKUs and have no
    displaces line.
    """
    dim = card.get('dimension')
    enriched = dict(card)
    enriched.setdefault('analyst_hours', _focused_hours_for_card(card))
    enriched.setdefault('data_window_days', _data_window_days_for_card(card))
    # Issue #337: dimension-based gate plus an explicit per-card opt-out.
    # Cards in add-SKU dimensions can declare ``adds_skus=False`` when the
    # mechanic doesn't net out additional SKUs (e.g. exclusivity
    # negotiations, depth-deepen-within-existing-brand). The default
    # True keeps backwards compat - only the opt-out path needs to flip
    # the flag.
    adds_skus = card.get('adds_skus', True)
    if (
        dim in _ADD_SKU_DIMENSIONS
        and adds_skus
        and not _action_already_names_cut(card)
    ):
        enriched.setdefault('displaces', _default_displaces_copy())
    if not dim:
        return enriched
    # Issue #335: per-card-template wins over per-dimension default.
    # The template registry names the proof / protects KPIs that match
    # the card's specific mechanic (diversify vs cluster-collapse vs
    # exclusivity), so a GM doesn't read the same anchor-rebuild proof
    # on 5 of 7 merchandising cards.
    triad: _KpiTriad | None = None
    template = card.get('card_template')
    if isinstance(template, str) and template:
        triad = _KPI_BY_TEMPLATE.get(template)
    if triad is None:
        triad = _KPI_BY_DIM.get(dim)
    if triad is None:
        return enriched
    enriched.setdefault('moves_kpi', triad['moves_kpi'])
    enriched.setdefault('protects_kpi', triad['protects_kpi'])
    enriched.setdefault('proof_number', triad['proof_number'])
    return enriched

# Threshold floors for the callout. Below 60 hours one quarter of
# focused work covers it - no need to warn. Above 200 hours the action
# plan implies hiring against pain at the next revenue tier.
_BENCH_LOW_THRESHOLD = 60
_BENCH_HIGH_THRESHOLD = 200

# Focused-work hours per week assumed for the rendered ``weeks`` copy.
_FOCUSED_HOURS_PER_WEEK = 10


def _resolve_effort_label(card: dict[str, Any]) -> str | None:
    """Return the duration label for a card (e.g. '1-2 weeks').

    Falls back to the per-dimension default when the card doesn't
    carry an explicit ``effort_label``.
    """
    label_raw = card.get('effort_label')
    if not label_raw:
        dim = card.get('dimension')
        label_raw = _EFFORT_BY_DIM.get(dim) if dim else None
    if not isinstance(label_raw, str):
        return None
    return label_raw.strip().lower()


def _focused_hours_for_card(card: dict[str, Any]) -> int:
    """Issue #314: focused-work hours for a single card. Strips out
    calendar wait so the Workload Reality Check sums analyst time, not
    data windows. Returns 0 for cards whose label doesn't map (and
    therefore should not contribute to the workload total).
    """
    label = _resolve_effort_label(card)
    if label is None:
        return 0
    return _EFFORT_LABEL_HOURS.get(label, 0)


def _data_window_days_for_card(card: dict[str, Any]) -> int:
    """Issue #314: calendar wait time for a single card in days. Used by
    the checkpoint section so operators see 'data lands at day 14' and
    not '14 hours of labor'. Returns 0 when the label has no defined
    window (e.g. recurring cadence work).
    """
    label = _resolve_effort_label(card)
    if label is None:
        return 0
    return _EFFORT_LABEL_DATA_WINDOW_DAYS.get(label, 0)


def _estimate_total_effort_hours(cards: list[dict[str, Any]]) -> int:
    """Sum focused-work hours across all action cards.

    Issue #314: this sum is the Workload Reality Check input - it must
    NEVER include calendar wait time. Each card contributes only the
    operator's desk hours; sell-through windows / PO lead times surface
    separately on the card's data_window_days.

    Returns 0 on an empty list so the caller can short-circuit the
    bench-absorption callout entirely.
    """
    if not cards:
        return 0
    return sum(_focused_hours_for_card(card) for card in cards)


_THIN_COHORT_THRESHOLD = 5

# Issue #339: SKU-tier thresholds for the workload framing. A large
# flagship has buyer + content-lead seats; a 200-SKU single
# store is a GM-and-an-iPad. Same boilerplate at both ends reads as
# templating noise. Bands derived from the wave-3 review: <300 -> GM-
# only monthly sequencing, 300-1000 -> existing 'GM/owner workload',
# >1000 -> team-split copy.
_BENCH_SKU_TIER_SMALL_MAX = 300
_BENCH_SKU_TIER_LARGE_MIN = 1000


def _bench_absorption_note(
    cards: list[dict[str, Any]],
    *,
    cohort_size: int | None = None,
    home_sku_count: int | None = None,
) -> str | None:
    """Return the bench-absorption callout copy, or None when below threshold.

    PR 5.1d (#234): action plans don't flag when the proposed sequence
    requires roles a small operator doesn't have. The work absorbs into
    the GM/owner seat. The note acknowledges that explicitly when the
    total effort crosses one quarter of focused work.

    PR 5.11 (#282): only the ACTION-tier cards count toward the bench
    note. Hygiene-tier cards (sub-1pt maintenance) are explicitly
    framed elsewhere as 'ship them when the headline plan is in
    motion - they protect your score as you scale, not a place to
    spend executive bandwidth this quarter'. Including them here
    would contradict 'No improvements flagged' with a large workload
    estimate.

    Issue #333: when ``cohort_size`` is below the thin-cohort floor
    (default 5), prepend a 'thin cohort' caveat so the operator reads
    every cohort-relative number with the right confidence band. The
    underlying hours math stays unchanged - the caveat shapes the read.

    Issue #339: when ``home_sku_count`` lands in a tier outside the
    medium band (300-1000), swap the workload framing. A large
    flagship gets team-split copy; a 200-SKU single-store gets
    monthly sequencing. The same one-size-fits-all boilerplate at
    both ends erodes trust.
    """
    action_cards = [
        c for c in cards
        if isinstance(c, dict) and c.get('tier') == 'action'
    ]
    total_hours = _estimate_total_effort_hours(action_cards)
    if total_hours < _BENCH_LOW_THRESHOLD:
        return None
    weeks = max(1, round(total_hours / _FOCUSED_HOURS_PER_WEEK))
    # Issue #333: thin-cohort prefix when cohort_size < threshold.
    thin_prefix = ''
    if cohort_size is not None and cohort_size < _THIN_COHORT_THRESHOLD:
        thin_prefix = (
            f'Thin cohort ({cohort_size} comps) - every cohort-relative '
            f'number here is directional, not prescriptive. '
        )
    body = _bench_absorption_body(
        total_hours=total_hours,
        weeks=weeks,
        home_sku_count=home_sku_count,
    )
    return thin_prefix + body


def _bench_absorption_body(
    *,
    total_hours: int,
    weeks: int,
    home_sku_count: int | None,
) -> str:
    """Issue #339: pick the workload framing based on SKU tier. Sizing
    bands are intentionally wide so the copy survives small menu
    fluctuations across reruns.

    SKU tier branches:
      - >1000 SKUs: team-split copy (buyer + content lead, GM holds
        calendar)
      - <300 SKUs: GM-only with monthly sequencing
      - 300-1000 (or unknown): existing GM/owner workload copy
    """
    if total_hours > _BENCH_HIGH_THRESHOLD:
        # >200h still implies the 'hire against pain' framing
        # regardless of SKU tier - that's the revenue-tier signal.
        return (
            f'This sequence is roughly {total_hours} hours of focused work, '
            f'equivalent to {weeks}+ weeks for a single-store operator. The '
            f'action plan implies hiring against pain (Pricing Manager, '
            f'Compliance lead, Marketing Manager) at the next revenue tier. '
            f'If you do not have those seats, treat this as the 12-month '
            f'roadmap, not the 90-day plan.'
        )
    if home_sku_count is not None and home_sku_count > _BENCH_SKU_TIER_LARGE_MIN:
        return (
            f'This sequence is roughly {total_hours} hours of focused work, '
            f'about {weeks} weeks at a steady cadence. At {home_sku_count} '
            f'SKUs the catalog is large enough to split this work across a '
            f'buyer and a content lead; the GM holds the calendar and '
            f'unblocks vendor / compliance dependencies.'
        )
    if home_sku_count is not None and home_sku_count < _BENCH_SKU_TIER_SMALL_MAX:
        return (
            f'This sequence is roughly {total_hours} hours of focused work, '
            f'about {weeks} weeks at a steady cadence. At {home_sku_count} '
            f'SKUs this lands in the GM/owner workload - sequence by month, '
            f'not quarter, and front-load the highest-impact cards before '
            f'the hygiene tier.'
        )
    return (
        f'This sequence is roughly {total_hours} hours of focused work, '
        f'about {weeks} weeks at a steady cadence. Most actions land in '
        f'the GM/owner workload at this revenue tier - pace yourself or '
        f'sequence by quarter.'
    )
