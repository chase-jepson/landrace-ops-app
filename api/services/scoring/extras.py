"""Phase 36+: extra report insights beyond the 8 core dimensions.

These derive from data we already have in the normalized menu and don't
introduce new menu reads or scoring weights. They surface as additional
panels on the report (not part of the overall_score math).

Modules:

- ``thc_pricing_curve``: per-category $/g/THC% premium vs cohort. Answers
  "is your potency-priced premium defensible?"
- ``price_ladder_gaps``: per-(category, size) price-tier histogram. Flags
  empty entry / mid / premium tiers the cohort fills.
- ``format_coverage``: keyword-driven concentrate / extract format
  matrix (live resin, distillate, rosin, hash, ...).
- ``inflated_thc_outliers``: SKU-level data-quality flags where THC%
  obviously violates physical limits (flower >35%, edibles >100% etc).

All four return jsonb-serializable dicts. ``build_extras`` returns the
combined payload that ``executor.py`` stuffs into ``report_blob``.

These insights are additive — they never modify the dimension scores —
so the rubric_version stays stable.
"""
from __future__ import annotations

import re
from collections.abc import Iterable
from statistics import median
from typing import Any

from api.services.scoring.assortment import (
    _canonical_category,
    _parse_grams,
    _parse_mg,
)
from api.services.scoring.state_context import anchor_brands_for
from api.services.scoring.types import NormalizedMenu, NormalizedProduct

# ---------------------------------------------------------------------------
# THC-pricing power curve
# ---------------------------------------------------------------------------
#
# For flower (the only category where THC% scales price reliably enough to
# anchor an analysis), compute a "potency premium index": how many cents
# per gram, per percent of THC, the home charges vs the cohort median.
#
#   thc_efficiency = ($ per gram) / thc_pct
#
# Higher = paying more for the same potency. We then rank home vs the
# cohort median and surface the worst offenders so the operator can
# de-list or re-tier them.

# Categories where THC is a primary price anchor. Flower has the cleanest
# signal; vapes also work but $/g there mixes hardware cost. Stick to
# flower for the v1.
_THC_CURVE_CATEGORIES: tuple[str, ...] = ('flower',)

# Need at least N home + cohort samples to anchor a curve; below this the
# cohort median is too noisy to be useful.
_MIN_THC_CURVE_SAMPLES = 8


def _flower_thc_efficiency(p: NormalizedProduct) -> float | None:
    """Return cents/g/%-THC, or None if any input is missing."""
    if not p.price_cents or p.price_cents <= 0:
        return None
    if not p.thc_pct or p.thc_pct <= 0:
        return None
    grams = _parse_grams(p.size)
    if not grams or grams <= 0:
        return None
    per_g = p.price_cents / grams
    return per_g / p.thc_pct


def thc_pricing_curve(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, Any]:
    """Return per-category potency-pricing premium and worst-offender SKUs.

    Output shape:
        {
          "categories": [
            {"category": "flower", "home_efficiency": 1.74, "cohort_median": 1.45,
             "premium_pct": 20, "sample_size_home": N, "sample_size_cohort": M,
             "worst_offenders": [{"name", "brand", "size", "price_cents",
                                  "thc_pct", "efficiency"}, ...]},
            ...
          ]
        }

    Skips categories without enough data; categories list may be empty.
    """
    out: dict[str, Any] = {'categories': []}
    for cat_key in _THC_CURVE_CATEGORIES:
        home_pairs: list[tuple[NormalizedProduct, float]] = []
        for p in home.products:
            cat = _canonical_category(p.category)
            if cat != cat_key:
                continue
            eff = _flower_thc_efficiency(p)
            if eff is None:
                continue
            home_pairs.append((p, eff))

        cohort_effs: list[float] = []
        for menu in cohort:
            for p in menu.products:
                cat = _canonical_category(p.category)
                if cat != cat_key:
                    continue
                eff = _flower_thc_efficiency(p)
                if eff is None:
                    continue
                cohort_effs.append(eff)

        if (
            len(home_pairs) < _MIN_THC_CURVE_SAMPLES
            or len(cohort_effs) < _MIN_THC_CURVE_SAMPLES
        ):
            continue

        home_median = median(eff for _, eff in home_pairs)
        cohort_median = median(cohort_effs)
        premium_pct = (
            ((home_median - cohort_median) / cohort_median) * 100.0
            if cohort_median
            else 0.0
        )

        # Worst offenders: home flower SKUs whose efficiency is in the top
        # decile of HOME (priciest per THC% on the home menu) AND above
        # the cohort 75th percentile. These are the most actionable
        # re-tier candidates.
        cohort_sorted = sorted(cohort_effs)
        cohort_p75 = (
            cohort_sorted[int(len(cohort_sorted) * 0.75)]
            if cohort_sorted
            else float('inf')
        )
        home_sorted_eff = sorted(eff for _, eff in home_pairs)
        home_p90 = (
            home_sorted_eff[int(len(home_sorted_eff) * 0.90)]
            if home_sorted_eff
            else float('inf')
        )
        offenders = [
            {
                'name': p.name,
                'brand': p.brand,
                'size': p.size,
                'price_cents': p.price_cents,
                'thc_pct': p.thc_pct,
                'efficiency': round(eff, 2),
            }
            for (p, eff) in home_pairs
            if eff >= home_p90 and eff > cohort_p75
        ]
        # Sort offenders worst-first; cap at 10 so the panel stays scannable.
        offenders.sort(key=lambda r: r['efficiency'], reverse=True)
        offenders = offenders[:10]

        out['categories'].append({
            'category': cat_key,
            'home_efficiency': round(home_median, 2),
            'cohort_median': round(cohort_median, 2),
            'premium_pct': round(premium_pct, 1),
            'sample_size_home': len(home_pairs),
            'sample_size_cohort': len(cohort_effs),
            'worst_offenders': offenders,
        })
    return out


# ---------------------------------------------------------------------------
# Price-ladder gap detection
# ---------------------------------------------------------------------------
#
# For each (category, common-size) bucket, compute terciles (entry/mid/
# premium) on the COHORT prices. Then check whether the home menu has at
# least one SKU in each tercile. Empty terciles are gap signals.
#
# We focus on 3.5g flower, 1g flower, 1g vape, 100mg edible — the four
# baskets most retail ops shop on.

_PRICE_LADDER_BUCKETS: tuple[tuple[str, str, callable], ...] = (
    ('flower', '3.5g', lambda p: _parse_grams(p.size) == 3.5),
    ('flower', '1g', lambda p: _parse_grams(p.size) == 1.0),
    ('flower', '7g', lambda p: _parse_grams(p.size) == 7.0),
    ('flower', '14g', lambda p: _parse_grams(p.size) == 14.0),
    ('vape', '1g', lambda p: _parse_grams(p.size) == 1.0),
    ('vape', '0.5g', lambda p: _parse_grams(p.size) == 0.5),
    ('edible', '100mg', lambda p: _parse_mg(p.size) == 100.0),
    ('edible', '10mg', lambda p: _parse_mg(p.size) == 10.0),
    ('preroll', '1g', lambda p: _parse_grams(p.size) == 1.0),
)

_MIN_LADDER_COHORT_SAMPLES = 12


def _bucket_prices(
    products: Iterable[NormalizedProduct],
    cat_key: str,
    size_test: Any,
) -> list[int]:
    out: list[int] = []
    for p in products:
        cat = _canonical_category(p.category)
        if cat != cat_key:
            continue
        if not p.price_cents or p.price_cents <= 0:
            continue
        try:
            if not size_test(p):
                continue
        except Exception:  # noqa: BLE001 — size_test is best-effort
            continue
        out.append(p.price_cents)
    return out


def price_ladder_gaps(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, Any]:
    """For each (category, size) basket, flag missing entry / mid / premium tiers.

    Tiers are tercile thresholds of the cohort price distribution. A "gap"
    occurs when the cohort has 5+ SKUs in a tier and the home has 0.
    """
    rows: list[dict[str, Any]] = []
    for cat_key, size_label, size_test in _PRICE_LADDER_BUCKETS:
        cohort_prices: list[int] = []
        for menu in cohort:
            cohort_prices.extend(_bucket_prices(menu.products, cat_key, size_test))
        if len(cohort_prices) < _MIN_LADDER_COHORT_SAMPLES:
            continue

        cohort_sorted = sorted(cohort_prices)
        n = len(cohort_sorted)
        t1 = cohort_sorted[n // 3]
        t2 = cohort_sorted[(2 * n) // 3]

        home_prices = _bucket_prices(home.products, cat_key, size_test)

        def in_tier(prices: list[int], lo: int, hi: int) -> int:
            return sum(1 for p in prices if lo <= p < hi)

        # Three tiers: <t1 (entry), [t1, t2) (mid), >=t2 (premium).
        tiers = [
            ('entry', 0, t1),
            ('mid', t1, t2),
            ('premium', t2, 10**9),
        ]
        tier_summary = []
        gaps: list[str] = []
        for label, lo, hi in tiers:
            cohort_count = in_tier(cohort_prices, lo, hi)
            home_count = in_tier(home_prices, lo, hi)
            tier_summary.append({
                'tier': label,
                'price_range_cents': [lo, hi if hi < 10**8 else None],
                'home_skus': home_count,
                'cohort_skus': cohort_count,
            })
            if cohort_count >= 5 and home_count == 0:
                gaps.append(label)

        if not gaps:
            # Skip "all green" rows; the operator only wants action items.
            continue

        rows.append({
            'category': cat_key,
            'size_label': size_label,
            'tiers': tier_summary,
            'gaps': gaps,
            'cohort_size': len(cohort_prices),
            'home_size': len(home_prices),
        })

    return {'rows': rows}


# ---------------------------------------------------------------------------
# Format coverage matrix (concentrates / extracts / hash)
# ---------------------------------------------------------------------------
#
# Concentrate is one bucket in the existing assortment view, but a $50
# 1g distillate is a totally different market from a $90 1g live rosin.
# Operators want to see format-level gaps. We pattern-match keywords on
# (name + description) for each format and report counts.

_CONCENTRATE_FORMATS: dict[str, tuple[str, ...]] = {
    'live resin': ('live resin',),
    'live rosin': ('live rosin',),
    'cured resin': ('cured resin',),
    'distillate': ('distillate',),
    'rosin': ('rosin',),  # catches rosin not already classified as live rosin
    'sauce': ('sauce', 'terp sauce'),
    'badder': ('badder', 'batter'),
    'diamonds': ('diamonds', 'diamond'),
    'crumble': ('crumble',),
    'shatter': ('shatter',),
    'hash': ('hash', 'bubble hash', 'kief', 'temple ball'),
    'ice water hash': ('ice water hash', 'ice hash'),
}

# PR 5.1c (#171): per-format anchor brands for the
# concentrate-format-mix panel. Surfaced alongside each format row so
# the operator sees 'live rosin: 710 LABS / NASHA / Garcia Hand Picked'
# instead of the generic 'talk to your distributor' nudge. Keep the list to
# 2-3 anchors per format: names a shopper recognises at the shelf.
_FORMAT_ANCHOR_BRANDS: dict[str, tuple[str, ...]] = {
    'live rosin': ('710 LABS', 'NASHA', 'Garcia Hand Picked'),
    'live resin': ('Stiiizy LIVE', 'Cosmic Concentrates', 'Raw Garden'),
    'cured resin': ('Raw Garden', 'Connected'),
    'rosin': ('710 LABS', 'NASHA'),
    'hash': ('Garcia Hand Picked', 'Maven Hashish'),
    'ice water hash': ('Garcia Hand Picked', 'NASHA'),
    'distillate': ('Stiiizy', 'Raw Garden'),
    'sauce': ('Cosmic Concentrates', 'Raw Garden'),
    'badder': ('Cosmic Concentrates', 'Connected'),
    'diamonds': ('Cosmic Concentrates', 'Raw Garden'),
    'crumble': ('Raw Garden',),
    'shatter': ('Raw Garden',),
}

_FORMAT_CATEGORIES = ('concentrate',)


# Issue #312: bridge between concentrate-format-coverage keys and the
# state-resolved anchor-brand table keys. The state table uses coarser
# buckets (rosin / hash / flower_premium / vape_premium) because state
# regulators don't draw fine format distinctions; we collapse the live
# rosin / rosin / hash / ice water hash rows onto the state bucket they
# share. Unmapped formats fall through to the global anchor list.
_STATE_ANCHOR_BUCKET_BY_FORMAT: dict[str, str] = {
    'live rosin': 'rosin',
    'rosin': 'rosin',
    'hash': 'hash',
    'ice water hash': 'hash',
}


def _resolve_format_anchor_brands(
    fmt: str,
    *,
    home_state: str | None,
    cohort_brands: set[str],
) -> list[str]:
    """Pick anchor brands for a concentrate format.

    Prefer state-resolved candidates that also appear in the cohort
    menus (i.e. brands demonstrably in-state AND in the local market).
    Fall back to the global CA-biased list only when the state table
    has no opinion or the cohort filter produces nothing - that path
    preserves legacy behaviour for states we haven't seeded yet.
    """
    bucket = _STATE_ANCHOR_BUCKET_BY_FORMAT.get(fmt)
    if home_state and bucket:
        state_picks = anchor_brands_for(
            home_state,
            format_key=bucket,
            in_cohort=cohort_brands,
        )
        if state_picks:
            return state_picks[:3]
    return list(_FORMAT_ANCHOR_BRANDS.get(fmt, ()))


def _classify_format(p: NormalizedProduct) -> set[str]:
    """Return the set of format keywords matched in name/description."""
    text = ' '.join(filter(None, [p.name or '', p.description or ''])).lower()
    if not text:
        return set()
    matched: set[str] = set()
    # Order matters slightly: "live rosin" should win over "rosin".
    if 'live rosin' in text:
        matched.add('live rosin')
    if 'live resin' in text:
        matched.add('live resin')
    if 'cured resin' in text:
        matched.add('cured resin')
    for fmt, keywords in _CONCENTRATE_FORMATS.items():
        if fmt in matched:
            continue
        for kw in keywords:
            if kw in text:
                matched.add(fmt)
                break
    # If we matched 'live rosin' or 'live resin', drop bare 'rosin' to
    # avoid double-counting the same SKU.
    if 'live rosin' in matched and 'rosin' in matched:
        matched.discard('rosin')
    return matched


def format_coverage(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
    *,
    home_state: str | None = None,
) -> dict[str, Any]:
    """Return concentrate format mix for home vs cohort.

    Output shape:
        {
          "formats": [
            {"format": "live resin", "home_count": 0, "cohort_avg_count": 8.4,
             "cohort_carry_pct": 90, "is_gap": True},
            ...
          ],
          "summary": "5 of 12 formats are gaps you should consider adding."
        }
    """
    home_counts: dict[str, int] = dict.fromkeys(_CONCENTRATE_FORMATS, 0)
    cohort_per_store: list[dict[str, int]] = []

    def _count(menu: NormalizedMenu) -> dict[str, int]:
        local = dict.fromkeys(_CONCENTRATE_FORMATS, 0)
        for p in menu.products:
            cat = _canonical_category(p.category)
            if cat not in _FORMAT_CATEGORIES:
                continue
            for fmt in _classify_format(p):
                if fmt in local:
                    local[fmt] += 1
        return local

    home_counts = _count(home)
    for menu in cohort:
        cohort_per_store.append(_count(menu))

    # Issue #312: collect the brand set the cohort actually carries so
    # the state-resolved anchor picker can filter to brands that show up
    # locally. Without this filter we'd recommend a brand that ships in
    # NJ but not in this cohort's menus.
    cohort_brands: set[str] = set()
    for menu in cohort:
        for p in menu.products:
            if p.brand:
                cohort_brands.add(p.brand)

    rows: list[dict[str, Any]] = []
    for fmt in _CONCENTRATE_FORMATS:
        cohort_counts = [c[fmt] for c in cohort_per_store]
        avg = (sum(cohort_counts) / len(cohort_counts)) if cohort_counts else 0.0
        # "Carry %" = how many cohort stores have at least one SKU in this format.
        carry = sum(1 for c in cohort_counts if c > 0)
        carry_pct = (carry / len(cohort_counts) * 100.0) if cohort_counts else 0.0
        home_count = home_counts.get(fmt, 0)
        # Issue #297: gap logic was rejecting legitimate holes. Live
        # resin at cohort_carry_pct=60 / avg=2.7 / home=0 used to read
        # is_gap=False because the avg-threshold was 3.0, so operators
        # missed assortment holes the data already had. The new rules:
        #
        #   - home_count == 0 AND carry_pct >= 50:           gap
        #   - home_count <= avg/2 AND carry_pct >= 60:       gap
        #   - legacy rule (carry_pct >= 50 AND avg >= 3.0 AND home <= 1):
        #     kept so existing fixtures still flag.
        is_gap = (
            (home_count == 0 and carry_pct >= 50)
            or (home_count <= avg / 2 and carry_pct >= 60 and avg > 0)
            or (carry_pct >= 50 and avg >= 3.0 and home_count <= 1)
        )
        rows.append({
            'format': fmt,
            'home_count': home_counts.get(fmt, 0),
            'cohort_avg_count': round(avg, 1),
            'cohort_carry_pct': round(carry_pct, 0),
            'is_gap': is_gap,
            # PR 5.1c (#171) + issue #312: per-format anchor brands. When
            # a home_state is provided, prefer brands that operate in
            # that state AND show up in this cohort's menus; else fall
            # back to the (CA-biased) global list. Keep to 3 anchors.
            'anchor_brands': _resolve_format_anchor_brands(
                fmt,
                home_state=home_state,
                cohort_brands=cohort_brands,
            ),
        })

    rows.sort(key=lambda r: (-int(r['is_gap']), -r['cohort_avg_count']))
    gap_count = sum(1 for r in rows if r['is_gap'])
    summary = (
        f'{gap_count} of {len(rows)} formats are gaps your cohort fills.'
        if gap_count > 0
        else 'No major concentrate format gaps detected.'
    )
    return {'formats': rows, 'summary': summary, 'gap_count': gap_count}


# ---------------------------------------------------------------------------
# Inflated-THC outlier QA
# ---------------------------------------------------------------------------
#
# Cap by category AND product format. The legacy version applied a flat 35%
# cap to all pre-rolls and a flat 95% cap to all vapes, which produced ~98
# false-positive flags per run because:
#
#   - Infused pre-rolls (diamond-coated, distillate-mixed, hash-rolled,
#     moon-rocked) routinely test 35-55% Total THC because the joint
#     contains flower PLUS a high-potency adjunct. They are not
#     data errors.
#
#   - Liquid-diamond / diamond-sauce vape carts ratchet just past the
#     standard 95% distillate cap, so the cap needs to bump for that
#     format too.
#
# We resolve the cap by (canonical_category, format-detection on
# name+description) and emit the format tag per flagged item so the report
# panel can summarize "X infused, Y vanilla" instead of conflating them.

_THC_CAPS_BY_FORMAT: dict[str, float] = {
    # Issue #322: flower physical ceiling tightened from 32% -> 30%.
    # Most state COA datasets put 30% as the realistic
    # top end on non-infused flower. The 31-32% range gets a borderline
    # band below so operators can see what's been accepted-but-implausible.
    'flower': 30.0,
    # Vanilla pre-rolls inherit flower's ceiling - the joint is just flower.
    'preroll_vanilla': 30.0,
    # Infused pre-rolls (35-55%+ is legitimate). Cap at 60% to flag
    # only genuinely improbable declarations.
    'preroll_infused': 60.0,
    # Standard distillate vape carts plausibly test 80-90% combined-THC;
    # 92% is the practical ceiling for non-diamond-sauce hardware.
    'vape_vanilla': 92.0,
    # Liquid-diamond / diamond-sauce cart cap.
    'vape_diamond': 99.0,
    # Distillate concentrates legitimately test 99%; only flag near-100%.
    'concentrate': 99.5,
}

# Issue #322: borderline band per format. SKUs that fall between the
# "realistic top" and the physical cap render as 'borderline'
# in the outlier panel - operator sees both groups so the rubric drift
# is visible without forcing a single hard reject threshold.
_THC_BORDERLINE_BY_FORMAT: dict[str, float] = {
    'flower': 30.0,             # 30.0-32.0 -> borderline
    'preroll_vanilla': 30.0,    # 30.0-32.0 -> borderline
    'preroll_infused': 55.0,    # 55.0-60.0 -> borderline
    'vape_vanilla': 88.0,       # 88.0-92.0 -> borderline
    'vape_diamond': 92.0,       # 92.0-99.0 -> borderline
    'concentrate': 95.0,        # 95.0-99.5 -> borderline
}

# Infused-pre-roll signals on (name + description). Includes:
# - Generic infused / coated / diamond / distillate / hash / kief / rosin keywords
# - Moon rocks, caviar cones, and similar engineered formats
# - Brand-specific lines that are exclusively infused.
# Apostrophe-tolerant: matches "40s", "40's", "40 's".
_INFUSED_PREROLL_PATTERNS = re.compile(
    r"""
    \b(?:
        infused
        | moon\s*rocks?
        | moonrocks?
        | caviar(?:\s+cones?)?
        | diamonds?
        | distillate
        | hash[\s-]?infused
        | rosin[\s-]?infused
        | kief[\s-]?infused
        | coated
        | infused\s+(?:joint|blunt)s?
        | chill\s+stix?
        | 40\s*'?\s*'?\s*s          # 40s, 40's, 40 's variants
        | loosies\s+infused
    )\b
    """,
    re.IGNORECASE | re.VERBOSE,
)

# Brand allowlist: brands whose line is exclusively infused. If the regex
# misses a name, the brand catch-all still classifies the product correctly.
_INFUSED_PREROLL_BRANDS: frozenset[str] = frozenset({
    'stiiizy',
    'loosies',
    'better bee',
    'terp talk',
    'presidential',
    'presidential rx',
})

# Diamond-vape signals on (name + description). Liquid diamonds, diamond
# sauce, and live-resin diamonds are the formats that legitimately push
# combined-THC over the standard distillate cap.
_DIAMOND_VAPE_PATTERNS = re.compile(
    r"""
    \b(?:
        liquid\s*diamonds?
        | diamond\s*sauce
        | live\s*resin\s*diamonds?
        | diamonds?(?:\s+(?:cart|cartridge|aio|all[\s-]?in[\s-]?one|disposable))
    )\b
    """,
    re.IGNORECASE | re.VERBOSE,
)


def _is_infused_preroll(p: NormalizedProduct) -> bool:
    """Detect when a pre-roll is engineered for elevated combined THC.

    A combined-THC reading of 35-55%+ is legitimate for these.
    """
    haystack = f'{p.name or ""} {p.description or ""}'
    if _INFUSED_PREROLL_PATTERNS.search(haystack):
        return True
    brand = (p.brand or '').strip().lower()
    return brand in _INFUSED_PREROLL_BRANDS


def _is_diamond_vape(p: NormalizedProduct) -> bool:
    """Detect liquid-diamond / diamond-sauce vape carts that legitimately
    test above the 92% standard-distillate ceiling.
    """
    haystack = f'{p.name or ""} {p.description or ""}'
    return bool(_DIAMOND_VAPE_PATTERNS.search(haystack))


def _resolve_thc_cap(
    p: NormalizedProduct,
    canon_cat: str,
) -> tuple[str, float] | None:
    """Return (format_tag, cap_pct) for the product, or None if the
    category has no plausibility cap defined.
    """
    if canon_cat == 'flower':
        return 'flower', _THC_CAPS_BY_FORMAT['flower']
    if canon_cat in ('preroll', 'pre-roll'):
        if _is_infused_preroll(p):
            return 'preroll_infused', _THC_CAPS_BY_FORMAT['preroll_infused']
        return 'preroll_vanilla', _THC_CAPS_BY_FORMAT['preroll_vanilla']
    if canon_cat == 'vape':
        if _is_diamond_vape(p):
            return 'vape_diamond', _THC_CAPS_BY_FORMAT['vape_diamond']
        return 'vape_vanilla', _THC_CAPS_BY_FORMAT['vape_vanilla']
    if canon_cat == 'concentrate':
        return 'concentrate', _THC_CAPS_BY_FORMAT['concentrate']
    return None


def inflated_thc_outliers(home: NormalizedMenu) -> dict[str, Any]:
    """Flag SKUs whose declared THC% breaks plausibility caps for the
    (category, format) pair.

    Each flagged item carries a `format` tag (e.g. 'preroll_vanilla',
    'preroll_infused', 'vape_diamond') and a `plausibility_band`:
      - 'rejected': above the format cap (clear data error or fraud)
      - 'borderline': above the "realistic top" but below the
        physical cap (accepted-but-implausible, often POS mislabel)

    Issue #322: borderline band surfaces the rubric drift the previous
    binary accept/reject masked. A flower SKU at 31% used to silently
    pass; now it renders as 'borderline' so operators see both bands.
    Infused pre-rolls and diamond vapes are NOT flagged at legitimate
    elevated potencies.
    """
    flagged: list[dict[str, Any]] = []
    for p in home.products:
        if p.thc_pct is None:
            continue
        cat = _canonical_category(p.category)
        if cat is None:
            continue
        resolved = _resolve_thc_cap(p, cat)
        if resolved is None:
            continue
        fmt_tag, cap = resolved
        borderline_floor = _THC_BORDERLINE_BY_FORMAT.get(fmt_tag)
        band: str | None = None
        if p.thc_pct > cap:
            band = 'rejected'
        elif borderline_floor is not None and p.thc_pct > borderline_floor:
            band = 'borderline'
        if band:
            flagged.append({
                'name': p.name,
                'brand': p.brand,
                'category': cat,
                'format': fmt_tag,
                'thc_pct': p.thc_pct,
                'cap': cap,
                'size': p.size,
                'plausibility_band': band,
            })
    # Rejected first (most severe), then borderline, then by thc_pct desc.
    flagged.sort(
        key=lambda r: (
            0 if r['plausibility_band'] == 'rejected' else 1,
            -r['thc_pct'],
        )
    )
    rejected_count = sum(1 for r in flagged if r['plausibility_band'] == 'rejected')
    borderline_count = sum(1 for r in flagged if r['plausibility_band'] == 'borderline')
    return {
        # Backwards-compat: existing FE reads `count` as "flagged at all".
        # The breakdown lives in the new sub-counts.
        'count': len(flagged),
        'rejected_count': rejected_count,
        'borderline_count': borderline_count,
        'caps': dict(_THC_CAPS_BY_FORMAT),
        'borderline_floors': dict(_THC_BORDERLINE_BY_FORMAT),
        'items': flagged[:20],
    }


# ---------------------------------------------------------------------------
# Brand depth — narrow-and-deep vs wide-and-shallow
# ---------------------------------------------------------------------------
#
# "Narrow and deep wins" for premium and lifestyle positioning:
# 25-30 brands, 5-15 SKUs each. Brand variety alone (which
# the existing merchandising dimension rewards) doesn't capture this —
# 50 brands with 1 SKU each looks "wider" but is actually thinner. We
# surface median SKUs/brand and compare to cohort so the operator can
# see whether their assortment is focused or fragmented.

_MIN_BRAND_DEPTH_PRODUCTS = 50  # avoid noisy results on tiny menus


def _brand_depth_stats(menu: NormalizedMenu) -> dict[str, float]:
    counts: dict[str, int] = {}
    for p in menu.products:
        if not p.brand:
            continue
        counts[p.brand] = counts.get(p.brand, 0) + 1
    if not counts:
        return {'brand_count': 0, 'median_skus_per_brand': 0.0, 'singleton_pct': 0.0}
    values = sorted(counts.values())
    median_val = float(median(values))
    singletons = sum(1 for v in values if v == 1)
    return {
        'brand_count': len(values),
        'median_skus_per_brand': median_val,
        'singleton_pct': singletons / len(values) * 100.0,
    }


def brand_depth(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, Any]:
    """Median SKUs per brand for home vs cohort. High median = narrow + deep
    (focused boutique). Low median + high singleton % = fragmented shelf.
    """
    if len(home.products) < _MIN_BRAND_DEPTH_PRODUCTS:
        return {}
    home_stats = _brand_depth_stats(home)
    cohort_medians: list[float] = []
    cohort_singletons: list[float] = []
    for m in cohort:
        s = _brand_depth_stats(m)
        if s.get('brand_count', 0) > 0:
            cohort_medians.append(s['median_skus_per_brand'])
            cohort_singletons.append(s['singleton_pct'])
    if not cohort_medians:
        return home_stats
    return {
        **home_stats,
        'cohort_median_skus_per_brand': round(median(cohort_medians), 1),
        'cohort_singleton_pct': round(median(cohort_singletons), 1),
    }


# ---------------------------------------------------------------------------
# SKU count posture — over-assorted vs under-assorted vs aligned
# ---------------------------------------------------------------------------
#
# Store format dictates SKU count ceiling.
# We don't know the operator's format, but we know their cohort. If the
# home menu is way over the cohort median, that's a "trim the tail"
# signal. Way under is a "fill assortment slots" signal. Within +/-25%
# of cohort median, we say "aligned" rather than push for either side.

_SKU_POSTURE_BAND = 0.25  # +/-25% from cohort median is "aligned"


def sku_count_posture(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, Any]:
    home_count = len(home.products)
    cohort_counts = [len(m.products) for m in cohort if len(m.products) > 0]
    if not cohort_counts:
        return {}
    cohort_med = median(cohort_counts)
    if cohort_med == 0:
        return {}
    delta_pct = (home_count - cohort_med) / cohort_med * 100.0
    if abs(delta_pct) <= _SKU_POSTURE_BAND * 100:
        posture = 'aligned'
        message = (
            f'Your {home_count} SKUs are within {_SKU_POSTURE_BAND * 100:.0f}% '
            'of the cohort median. Healthy size for this market.'
        )
    elif delta_pct > 0:
        posture = 'over_assorted'
        message = (
            f'Your menu carries {home_count} SKUs vs cohort median '
            f'{int(cohort_med)} ({delta_pct:+.0f}%). Watch for slow movers '
            'in the bottom velocity tier - quarterly SKU rationalization '
            'protects GMROI.'
        )
    else:
        posture = 'under_assorted'
        message = (
            f'Your menu carries {home_count} SKUs vs cohort median '
            f'{int(cohort_med)} ({delta_pct:+.0f}%). The mid-tier is the '
            'biggest empty-shelf risk - check your price-ladder coverage panel.'
        )
    return {
        'home_count': home_count,
        'cohort_median': int(cohort_med),
        'delta_pct': round(delta_pct, 1),
        'posture': posture,
        'message': message,
    }


# ---------------------------------------------------------------------------
# Tier band coverage — cohort-derived 3-band ladder + indistinguishable clusters
# ---------------------------------------------------------------------------
#
# A category has three QUALITY BANDS (Value / Mid / Top-Shelf), not three retail prices. A healthy mature
# market flower wall might carry SKUs at $22, $26, $30, $34, $38, $42,
# $48, $52, $58, $62 - ten distinct prices that read as three clean
# bands and works fine. The actual failure mode is indistinguishable
# SKU clusters inside a band ($35, $36, $38 with no quality story).
#
# This panel:
#   1. Derives each (category, common-size) basket's 3 bands from the
#      cohort price distribution via 1D k-means with k=3.
#   2. Counts the home's SKUs in each band.
#   3. Flags missing bands (mid is mandatory; top + value
#      gaps are reported as positioning observations).
#   4. Detects "indistinguishable clusters" - 3+ home SKUs sitting in
#      a price window narrower than 8% of the basket's mid-band width.

_BAND_BASKETS: tuple[tuple[str, str, Any], ...] = (
    ('flower', '3.5g', lambda p: _parse_grams(p.size) == 3.5),
    ('flower', '1g', lambda p: _parse_grams(p.size) == 1.0),
    ('flower', '7g', lambda p: _parse_grams(p.size) == 7.0),
    ('flower', '14g', lambda p: _parse_grams(p.size) == 14.0),
    ('vape', '1g', lambda p: _parse_grams(p.size) == 1.0),
    ('vape', '0.5g', lambda p: _parse_grams(p.size) == 0.5),
    ('edible', '100mg', lambda p: _parse_mg(p.size) == 100.0),
    ('edible', '10mg', lambda p: _parse_mg(p.size) == 10.0),
    ('preroll', '1g', lambda p: _parse_grams(p.size) == 1.0),
    ('concentrate', '1g', lambda p: _parse_grams(p.size) == 1.0),
)

_MIN_BAND_COHORT_SAMPLE = 15  # k-means with k=3 needs more than the ladder check
# "A few dollars apart with no quality story" is the failure mode
# here. We use the larger of (a) 20% of the mid band's centroid value,
# capped to $5 absolute, or (b) $3 absolute — whichever is tighter. This lands
# at roughly $3-5 of breathing room which matches "$35, $36, $38" examples
# without falsely flagging a clean $30 / $35 / $40 ladder.
_CLUSTER_WINDOW_PCT_OF_CENTROID = 0.20
_CLUSTER_WINDOW_MIN_CENTS = 300
_CLUSTER_WINDOW_MAX_CENTS = 500


def _kmeans_1d_three(values: list[int], iters: int = 25) -> tuple[float, float, float]:
    """1D k-means with k=3, init by terciles. Returns sorted centroids
    (low, mid, high) in the same units as `values`. Pure-python.
    """
    sorted_vals = sorted(values)
    n = len(sorted_vals)
    if n < 3:
        # Degenerate; just spread the bounds.
        lo = float(sorted_vals[0])
        hi = float(sorted_vals[-1])
        mid = (lo + hi) / 2.0
        return lo, mid, hi
    # Init centroids at the 1/6, 3/6, 5/6 quantiles - more stable than terciles.
    c1 = float(sorted_vals[n // 6])
    c2 = float(sorted_vals[n // 2])
    c3 = float(sorted_vals[(5 * n) // 6])
    for _ in range(iters):
        clusters: tuple[list[int], list[int], list[int]] = ([], [], [])
        for v in sorted_vals:
            d1 = abs(v - c1)
            d2 = abs(v - c2)
            d3 = abs(v - c3)
            if d1 <= d2 and d1 <= d3:
                clusters[0].append(v)
            elif d2 <= d3:
                clusters[1].append(v)
            else:
                clusters[2].append(v)
        new_c = []
        for cluster, fallback in zip(clusters, (c1, c2, c3)):
            new_c.append(sum(cluster) / len(cluster) if cluster else fallback)
        if abs(new_c[0] - c1) < 1 and abs(new_c[1] - c2) < 1 and abs(new_c[2] - c3) < 1:
            c1, c2, c3 = new_c
            break
        c1, c2, c3 = new_c
    return tuple(sorted([c1, c2, c3]))  # type: ignore[return-value]


def _band_boundaries_from_centroids(
    centroids: tuple[float, float, float],
) -> tuple[float, float]:
    """Boundaries between bands are the midpoints between adjacent centroids."""
    lo, mid, hi = centroids
    return (lo + mid) / 2.0, (mid + hi) / 2.0


def _detect_indistinguishable_clusters(
    home_prices: list[int],
    mid_centroid_cents: float,
) -> list[dict[str, Any]]:
    """Find 3+ SKUs sitting within a tight price window of each other.

    The window is `_CLUSTER_WINDOW_PCT_OF_CENTROID` × mid centroid, clamped
    to [_CLUSTER_WINDOW_MIN_CENTS, _CLUSTER_WINDOW_MAX_CENTS]. This roughly
    encodes the "$35, $36, $38 with no quality story" failure
    mode without false-flagging a clean $30 / $35 / $40 ladder where the
    SKUs are intentionally $5 apart.
    """
    raw_window = _CLUSTER_WINDOW_PCT_OF_CENTROID * mid_centroid_cents
    window_cents = max(
        _CLUSTER_WINDOW_MIN_CENTS,
        min(_CLUSTER_WINDOW_MAX_CENTS, raw_window),
    )
    sorted_prices = sorted(home_prices)
    clusters: list[dict[str, Any]] = []
    i = 0
    while i < len(sorted_prices):
        j = i
        while j + 1 < len(sorted_prices) and (
            sorted_prices[j + 1] - sorted_prices[i] <= window_cents
        ):
            j += 1
        size = j - i + 1
        if size >= 3:
            clusters.append({
                'low_cents': sorted_prices[i],
                'high_cents': sorted_prices[j],
                'sku_count': size,
            })
            i = j + 1  # skip past — no overlapping clusters
        else:
            i += 1
    return clusters


def tier_band_coverage(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, Any]:
    """For each (category, size) basket, derive the cohort's 3 quality
    bands via k-means, then check the home's coverage and flag
    indistinguishable SKU clusters within bands.

    Output:
        {
          "baskets": [
            {
              "category": "flower",
              "size_label": "3.5g",
              "bands": {
                "value":   {"min_cents": int, "max_cents": int, "centroid_cents": int,
                            "home_skus": N, "cohort_skus": M},
                "mid":     {...},
                "top":     {...},
              },
              "missing_bands": ["value"],   // bands the home has 0 SKUs in
              "indistinguishable_clusters": [
                {"low_cents": 3500, "high_cents": 3800, "sku_count": 3, "band": "mid"},
              ],
              "verdict": "healthy" | "missing_mid" | "fragmented" | "missing_anchor" | "not_carried",
              "cohort_size": int,
            },
            ...
          ]
        }

    Verdict cascade (highest priority first):
        - not_carried: home has 0 SKUs across all 3 bands. The store
          intentionally skips this size class - distinct from a band gap
          and not actionable as a "missing mid" finding (issue #223).
        - missing_mid: home has SKUs in other bands but 0 in mid - the
          most load-bearing failure when the store is operating in this
          size class.
        - missing_anchor: top band has 0 home SKUs (no anchor for mid).
        - fragmented: any indistinguishable cluster present.
        - healthy: otherwise.
    """
    rows: list[dict[str, Any]] = []
    for cat_key, size_label, size_test in _BAND_BASKETS:
        cohort_prices: list[int] = []
        for menu in cohort:
            cohort_prices.extend(_bucket_prices(menu.products, cat_key, size_test))
        if len(cohort_prices) < _MIN_BAND_COHORT_SAMPLE:
            continue
        home_prices = _bucket_prices(home.products, cat_key, size_test)

        centroids = _kmeans_1d_three(cohort_prices)
        b_low, b_high = _band_boundaries_from_centroids(centroids)
        bands_def = (
            ('value', 0, int(b_low), int(centroids[0])),
            ('mid', int(b_low), int(b_high), int(centroids[1])),
            ('top', int(b_high), 10**9, int(centroids[2])),
        )

        bands_out: dict[str, dict[str, int]] = {}
        for label, lo, hi, centroid in bands_def:
            home_count = sum(1 for p in home_prices if lo <= p < hi)
            cohort_count = sum(1 for p in cohort_prices if lo <= p < hi)
            bands_out[label] = {
                'min_cents': lo,
                'max_cents': hi if hi < 10**8 else None,  # type: ignore[dict-item]
                'centroid_cents': centroid,
                'home_skus': home_count,
                'cohort_skus': cohort_count,
            }

        missing_bands = [
            label for label, _, _, _ in bands_def
            if bands_out[label]['home_skus'] == 0
        ]

        # Indistinguishable clusters - window scales with mid-band centroid.
        clusters_raw = _detect_indistinguishable_clusters(home_prices, centroids[1])
        # Tag each cluster with which band it falls in by centroid.
        clusters_tagged: list[dict[str, Any]] = []
        for c in clusters_raw:
            mid_price = (c['low_cents'] + c['high_cents']) / 2.0
            band_label = (
                'value' if mid_price < b_low
                else 'mid' if mid_price < b_high
                else 'top'
            )
            clusters_tagged.append({**c, 'band': band_label})

        # Verdict logic, in priority order:
        # - not_carried: home has 0 SKUs across all 3 bands - the store
        #   skipped this size class entirely. Issue #223: previously this
        #   conflated with missing_mid because mid band was empty, but
        #   "no 3.5g flower at all" is context, not a band gap.
        # - missing_mid: mid band has 0 home SKUs - the most load-bearing
        #   failure when the store IS operating in this size class
        # - missing_anchor: top band has 0 home SKUs (no anchor to frame the mid)
        # - fragmented: any indistinguishable cluster present
        # - healthy: otherwise
        home_total = sum(b['home_skus'] for b in bands_out.values())
        if home_total == 0:
            verdict = 'not_carried'
        elif 'mid' in missing_bands:
            verdict = 'missing_mid'
        elif 'top' in missing_bands:
            verdict = 'missing_anchor'
        elif clusters_tagged:
            verdict = 'fragmented'
        else:
            verdict = 'healthy'

        rows.append({
            'category': cat_key,
            'size_label': size_label,
            'bands': bands_out,
            'missing_bands': missing_bands,
            'indistinguishable_clusters': clusters_tagged,
            'verdict': verdict,
            'cohort_size': len(cohort_prices),
            'home_size': len(home_prices),
        })

    # Sort: most concerning actionable verdicts first. not_carried sits last
    # because it's context (the store made a deliberate choice to skip this
    # size class), not a recommendation - issue #223.
    verdict_order = {
        'missing_mid': 0,
        'missing_anchor': 1,
        'fragmented': 2,
        'healthy': 3,
        'not_carried': 4,
    }
    rows.sort(key=lambda r: verdict_order[r['verdict']])
    return {'baskets': rows}


# ---------------------------------------------------------------------------
# Brand concentration risk - per-(category, brand) share
# ---------------------------------------------------------------------------
#
# PR 5.3 (#218): aim for a 25-35% per-brand cap
# inside any single category, before concentration becomes balance-sheet
# risk. The Brands view currently surfaces home top brands by absolute
# SKU count + % of total catalog. A 30% category dependence on one brand
# is invisible in that lens.
#
# This helper computes per-(category, brand) SKU share and flags any
# (category, brand) where the brand owns >= 25% of the category. Small
# categories below `_BRAND_CONCENTRATION_MIN_SKUS` are skipped so a
# 2-SKU tincture row doesn't read as "100% concentrated".
#
# Risk bands:
#   - 25-35%: ``watch``    (acceptable but worth tracking)
#   - 35-50%: ``high``     (negotiate diversification with the rep)
#   - 50%+:   ``critical`` (one-brand category, single point of failure)

_BRAND_CONCENTRATION_MIN_SKUS = 5  # per-category SKU floor
_BRAND_CONCENTRATION_FLOOR_PCT = 25.0
_BRAND_CONCENTRATION_HIGH_PCT = 35.0
_BRAND_CONCENTRATION_CRITICAL_PCT = 50.0


def _brand_concentration_risk_band(share_pct: float) -> str:
    if share_pct >= _BRAND_CONCENTRATION_CRITICAL_PCT:
        return 'critical'
    if share_pct >= _BRAND_CONCENTRATION_HIGH_PCT:
        return 'high'
    return 'watch'


# ---------------------------------------------------------------------------
# Cohort brand carry matrix (PR 5.4, issue #239)
# ---------------------------------------------------------------------------
#
# The brand-pickup recommendation only names the top-5 brands the cohort
# carries that the home doesn't, which makes it hard for an operator to
# scan defensive vs offensive gaps across the whole assortment. This
# helper surfaces the top-N brands the cohort carries broadly (>= 50%
# of cohort menus) along with the home's SKU count for each row (zero
# when the home doesn't carry the brand at all).
#
# Output is consumed by a new frontend panel that renders the matrix as
# a compact table inside the Catalog Breadth & Depth tab.

# Carriage floor: a brand needs to appear on at least this fraction of
# cohort menus before it surfaces. 50% mirrors the existing brand-
# pickup gate so the two views stay consistent.
_COHORT_BRAND_CARRY_FLOOR = 0.5

# Cap the matrix at the top-N rows by cohort penetration so the panel
# stays scannable on a single screen. 10 rows comfortably fits an
# eight-column compact table without pagination.
_COHORT_BRAND_CARRY_LIMIT = 10


def cohort_brand_carry(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, Any]:
    """Return the top brands carried by >= half of the cohort along with
    home SKU counts (zero where the home doesn't carry the brand).

    Output shape:
        {
            'rows': [
                {
                    'brand': str,
                    'cohort_carry_pct': float,    # 0-100, rounded to 1dp
                    'cohort_store_count': int,
                    'cohort_total_skus': int,     # union of cohort SKUs
                    'home_sku_count': int,
                },
                ...
            ],
            'cohort_size': int,
        }

    Rows are sorted by ``cohort_carry_pct`` descending so the most
    broadly-carried brands lead. Capped at ``_COHORT_BRAND_CARRY_LIMIT``
    rows. Returns an empty rows list when the cohort is empty.
    """
    cohort_size = len(cohort)
    if cohort_size == 0:
        return {'rows': [], 'cohort_size': 0}

    home_counts: dict[str, int] = {}
    for p in home.products:
        if not p.brand:
            continue
        # Use the source-cased brand for display; we de-dup by case-
        # insensitive key downstream so home/cohort match cleanly.
        home_counts[p.brand.strip()] = home_counts.get(p.brand.strip(), 0) + 1

    # case-insensitive carriage lookup
    cohort_stores_per_brand: dict[str, set[int]] = {}
    cohort_skus_per_brand: dict[str, int] = {}
    cohort_display: dict[str, str] = {}
    for idx, menu in enumerate(cohort):
        store_brands: set[str] = set()
        for p in menu.products:
            if not p.brand:
                continue
            display = p.brand.strip()
            key = display.lower()
            if not key:
                continue
            cohort_stores_per_brand.setdefault(key, set()).add(idx)
            cohort_skus_per_brand[key] = cohort_skus_per_brand.get(key, 0) + 1
            store_brands.add(key)
            cohort_display.setdefault(key, display)

    rows: list[dict[str, Any]] = []
    floor_stores = max(1, int(round(cohort_size * _COHORT_BRAND_CARRY_FLOOR)))
    for key, stores in cohort_stores_per_brand.items():
        store_count = len(stores)
        if store_count < floor_stores:
            continue
        display = cohort_display.get(key, key)
        # Match home count case-insensitively so 'Stiiizy' and 'STIIIZY'
        # collapse to one row.
        home_sku_count = sum(
            n for brand, n in home_counts.items() if brand.lower() == key
        )
        rows.append({
            'brand': display,
            'cohort_carry_pct': round(100 * store_count / cohort_size, 1),
            'cohort_store_count': store_count,
            'cohort_total_skus': cohort_skus_per_brand[key],
            'home_sku_count': home_sku_count,
        })
    rows.sort(
        key=lambda r: (
            -r['cohort_carry_pct'],
            -r['cohort_total_skus'],
            r['brand'].lower(),
        )
    )
    return {
        'rows': rows[:_COHORT_BRAND_CARRY_LIMIT],
        'cohort_size': cohort_size,
    }


def brand_concentration(home: NormalizedMenu) -> dict[str, Any]:
    """Per-(category, brand) SKU concentration. Returns one row per
    (category, brand) where the brand owns >= 25% of the category.

    Shape:
        {
            'rows': [
                {
                    'category': str,
                    'brand': str,
                    'sku_count': int,
                    'category_sku_count': int,
                    'share_pct': float,    # 0-100, rounded to 1dp
                    'risk_band': 'watch' | 'high' | 'critical',
                },
                ...
            ]
        }

    Rows are sorted by ``share_pct`` descending so the riskiest
    concentration leads.
    """
    # Bucket (category, brand) -> count and category -> total count.
    # Issue #354/#360: the category denominator must count ALL SKUs in the
    # category (branded + unbranded), not just branded ones. A branded-only
    # denominator inflated share_pct ~2x and disagreed with the
    # category_breakdown count shown elsewhere in the report. pair_counts stays branded-only
    # (an unbranded SKU can't be attributed to a brand), but the share is now
    # brand-SKUs / full-category-SKUs.
    pair_counts: dict[tuple[str, str], int] = {}
    category_totals: dict[str, int] = {}
    for p in home.products:
        if not p.category:
            continue
        category_totals[p.category] = category_totals.get(p.category, 0) + 1
        if not p.brand:
            continue
        key = (p.category, p.brand)
        pair_counts[key] = pair_counts.get(key, 0) + 1

    rows: list[dict[str, Any]] = []
    for (category, brand), sku_count in pair_counts.items():
        total = category_totals.get(category, 0)
        if total < _BRAND_CONCENTRATION_MIN_SKUS:
            continue
        share_pct = sku_count / total * 100.0
        if share_pct < _BRAND_CONCENTRATION_FLOOR_PCT:
            continue
        rows.append({
            'category': category,
            'brand': brand,
            'sku_count': sku_count,
            'category_sku_count': total,
            'share_pct': round(share_pct, 1),
            'risk_band': _brand_concentration_risk_band(share_pct),
        })
    rows.sort(key=lambda r: r['share_pct'], reverse=True)
    return {'rows': rows}


# ---------------------------------------------------------------------------
# Cut candidates (issue #316)
# ---------------------------------------------------------------------------
#
# The brand-pickup / format-coverage / breadth cards all invoke the
# "fund every add with a cut" rule, but the report nowhere identifies
# the candidate cuts. Operators are left to source them from a separate
# spreadsheet pass, and the action plan reads as one-sided "add more"
# guidance.
#
# This panel scans the home menu for three tail-management failure modes:
#
#   1. Indistinguishable-cluster excess: a (category, size) basket
#      with 3+ SKUs sitting within a tight price window. The cluster
#      has at most one anchor SKU; the rest are functionally
#      interchangeable and dilute shopper choice. Mark every SKU above
#      the cheapest two as a cut candidate.
#   2. Price-bomb outliers: SKUs priced below 2 stdev from their
#      (category, size) cohort benchmark. Either a data-entry error or
#      a margin-bleed leftover - either way, a candidate.
#   3. Orphan-brand tails: brands with <= 2 SKUs in the home menu.
#      Two SKUs is not enough depth to anchor a brand story; the
#      operator carries them out of habit, not because the brand is
#      pulling weight in the category.

_CUT_OUTLIER_STDEV = 2.0
_CUT_ORPHAN_MAX_SKUS = 2


def _cohort_size_price_stats(
    cohort: list[NormalizedMenu],
) -> dict[tuple[str, str], tuple[float, float]]:
    """For each (category, size), return (mean, stdev) in cents across
    the cohort. Used by the price-bomb outlier branch of cut_candidates.
    Skips groups with fewer than 5 cohort observations - stdev on tiny
    samples is too noisy to flag a SKU as 'below cohort floor'.
    """
    from statistics import fmean, pstdev

    by_group: dict[tuple[str, str], list[int]] = {}
    for m in cohort:
        for p in m.products:
            if p.price_cents is None or not p.category or not p.size:
                continue
            by_group.setdefault((p.category, p.size), []).append(p.price_cents)
    out: dict[tuple[str, str], tuple[float, float]] = {}
    for key, prices in by_group.items():
        if len(prices) < 5:
            continue
        out[key] = (fmean(prices), pstdev(prices))
    return out


def cut_candidates(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, Any]:
    """Issue #316: produce a ranked list of cut candidates the operator
    can offset against the add-SKU recommendations elsewhere in the
    report. Output shape:

        {
          "candidates": [
            {
              "product_id": "abc123",
              "name": "Brand Name 3.5g",
              "brand": "...",
              "category": "flower",
              "size": "3.5g",
              "price_cents": 4200,
              "reason": "indistinguishable_cluster" | "price_outlier" | "orphan_brand_tail",
              "reason_detail": "Brand carries 2 SKUs total across the menu",
            },
            ...
          ],
          "summary": "12 SKUs flagged as cut candidates (8 cluster
                      redundancies, 1 price outlier, 3 orphan-brand tails).",
        }

    Candidates are de-duplicated by product_id so a SKU that trips two
    rules surfaces once with the most-actionable reason
    (price_outlier > indistinguishable_cluster > orphan_brand_tail).
    """
    candidates: dict[str, dict[str, Any]] = {}
    reason_priority = {
        'price_outlier': 3,
        'indistinguishable_cluster': 2,
        'orphan_brand_tail': 1,
    }

    def _record(product: NormalizedProduct, reason: str, detail: str) -> None:
        if not product.id:
            return
        existing = candidates.get(product.id)
        if existing is not None and reason_priority[existing['reason']] >= reason_priority[reason]:
            return
        candidates[product.id] = {
            'product_id': product.id,
            'name': product.name,
            'brand': product.brand,
            'category': product.category,
            'size': product.size,
            'price_cents': product.price_cents,
            'reason': reason,
            'reason_detail': detail,
        }

    # Rule 1: indistinguishable-cluster excess. Group home SKUs by
    # (category, size) and flag everything beyond the two anchor prices
    # when 3+ SKUs sit inside a tight window of each other.
    by_group: dict[tuple[str, str], list[NormalizedProduct]] = {}
    for p in home.products:
        if p.price_cents is None or not p.category or not p.size:
            continue
        by_group.setdefault((p.category, p.size), []).append(p)
    for (category, size), products in by_group.items():
        sorted_products = sorted(products, key=lambda x: x.price_cents or 0)
        prices = [p.price_cents for p in sorted_products if p.price_cents is not None]
        if len(prices) < 3:
            continue
        # Re-use the cluster detector so this and tier_band_coverage stay
        # in lock-step on what 'indistinguishable' means.
        mid = prices[len(prices) // 2]
        clusters = _detect_indistinguishable_clusters(prices, float(mid))
        for cluster in clusters:
            lo = cluster['low_cents']
            hi = cluster['high_cents']
            in_cluster = [
                p for p in sorted_products
                if p.price_cents is not None and lo <= p.price_cents <= hi
            ]
            # Keep the two anchor SKUs (cheapest + most expensive in the
            # cluster). Everything else is redundant relative to the
            # shopper's mental model.
            if len(in_cluster) <= 2:
                continue
            extras_to_cut = in_cluster[1:-1]
            for p in extras_to_cut:
                if lo == hi:
                    detail = (
                        f'{len(in_cluster)} SKUs priced identically at '
                        f'${lo / 100:.2f} in {category} {size}'
                    )
                else:
                    detail = (
                        f'{len(in_cluster)} SKUs cluster between '
                        f'${lo / 100:.2f} and ${hi / 100:.2f} in '
                        f'{category} {size}'
                    )
                _record(p, 'indistinguishable_cluster', detail)

    # Rule 2: price-bomb outliers. Compare to (category, size) cohort
    # mean / stdev; flag SKUs >= 2 stdev below.
    cohort_stats = _cohort_size_price_stats(cohort)
    for p in home.products:
        if p.price_cents is None or not p.category or not p.size:
            continue
        stats = cohort_stats.get((p.category, p.size))
        if stats is None:
            continue
        mean, stdev = stats
        if stdev <= 0:
            continue
        z = (p.price_cents - mean) / stdev
        if z <= -_CUT_OUTLIER_STDEV:
            detail = (
                f'Priced ${p.price_cents / 100:.2f} vs cohort mean '
                f'${mean / 100:.2f} ({abs(z):.1f} stdev below)'
            )
            _record(p, 'price_outlier', detail)

    # Rule 3: orphan-brand tails. A brand carrying <= 2 SKUs across the
    # whole home menu isn't pulling weight.
    brand_sku_counts: dict[str, int] = {}
    for p in home.products:
        if p.brand:
            brand_sku_counts[p.brand] = brand_sku_counts.get(p.brand, 0) + 1
    for p in home.products:
        if not p.brand:
            continue
        count = brand_sku_counts.get(p.brand, 0)
        if 0 < count <= _CUT_ORPHAN_MAX_SKUS:
            detail = (
                f'{p.brand} carries {count} SKU'
                f"{'' if count == 1 else 's'} total across the menu"
            )
            _record(p, 'orphan_brand_tail', detail)

    rows = sorted(
        candidates.values(),
        key=lambda r: (
            -reason_priority[r['reason']],
            (r['category'] or ''),
            (r['brand'] or ''),
            (r['name'] or ''),
        ),
    )

    if not rows:
        summary = 'No cut candidates flagged - tail looks clean.'
    else:
        per_reason: dict[str, int] = {}
        for r in rows:
            per_reason[r['reason']] = per_reason.get(r['reason'], 0) + 1
        parts: list[str] = []
        for reason_key, label in (
            ('indistinguishable_cluster', 'cluster redundancies'),
            ('price_outlier', 'price outliers'),
            ('orphan_brand_tail', 'orphan-brand tails'),
        ):
            n = per_reason.get(reason_key, 0)
            if n > 0:
                parts.append(f'{n} {label}')
        summary = (
            f'{len(rows)} SKU{"s" if len(rows) != 1 else ""} flagged as cut '
            f'candidates ({", ".join(parts)}).'
        )

    return {'candidates': rows, 'summary': summary}


# ---------------------------------------------------------------------------
# Combined entry point
# ---------------------------------------------------------------------------


def build_extras(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
    *,
    home_state: str | None = None,
) -> dict[str, Any]:
    """Compute every extras panel. Cohort can be empty — each panel
    degrades gracefully (returns an empty result rather than raising).

    ``home_state`` (issue #312) lets format-coverage filter anchor-brand
    candidates to brands that demonstrably operate in the home state +
    the cohort menus. Omitted = falls back to the legacy global anchor
    list (CA-biased).
    """
    return {
        'thc_pricing_curve': thc_pricing_curve(home, cohort),
        'price_ladder_gaps': price_ladder_gaps(home, cohort),
        'format_coverage': format_coverage(home, cohort, home_state=home_state),
        'inflated_thc_outliers': inflated_thc_outliers(home),
        'brand_depth': brand_depth(home, cohort),
        'sku_count_posture': sku_count_posture(home, cohort),
        # iter 65: tier_count_per_category was retired - it counted distinct
        # $5 price buckets, but what matters is
        # three quality bands, not three retail prices. The replacement
        # below derives bands from the cohort and flags missing bands +
        # indistinguishable SKU clusters.
        'tier_band_coverage': tier_band_coverage(home, cohort),
        # PR 5.3 (#218): per-(category, brand) concentration risk. Surfaces
        # category-level brand dependence the absolute top-brands view misses.
        'brand_concentration': brand_concentration(home),
        # PR 5.4 (#239): top-N brands the cohort carries broadly with home
        # SKU counts so the operator can spot defensive vs offensive gaps
        # without parsing the full leaderboard.
        'cohort_brand_carry': cohort_brand_carry(home, cohort),
        # Issue #316: candidate SKUs the operator can cut to fund every
        # add-SKU recommendation elsewhere in the report. Sourced from
        # indistinguishable price clusters, price-bomb outliers vs
        # cohort, and orphan-brand tails.
        'cut_candidates': cut_candidates(home, cohort),
    }
