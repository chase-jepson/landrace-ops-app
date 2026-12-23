"""Dimension: pricing_competitiveness.

IQR-winsorized cohort mean per (category, size) group (D-13). Iteration 7
(#46 follow-on): added a (category, brand+strain) fallback so the score
remains useful when sizes are missing from one side of the comparison.

PR 5.2 (#166, #168, #182): two correctness fixes shipped together.
1. Sign convention: ``avg_delta_pct_vs_cohort`` is now signed so positive
   = home is MORE EXPENSIVE than cohort, negative = home is CHEAPER.
   This matches natural English ("you are 5% over market") and the
   independent computation in improvements._pricing_card. The legacy
   ``avg_delta_pct`` key (positive = cheaper) is gone from the evidence
   payload; the rubric_version bump signals the shape change.
2. Symmetric scoring: the raw score now rewards parity with the cohort
   median and penalizes deviation in EITHER direction. Going 15% below
   cohort is a deliberate Value-Volume chassis, not an objectively good
   score on a "competitiveness" dimension; it should score the same as
   15% above, which is deliberate premium positioning. Per-chassis
   defense lives in improvements._pricing_card's copy.
"""
from __future__ import annotations

import re
from collections import defaultdict
from statistics import fmean, quantiles

from api.services.scoring.types import DimensionResult, NormalizedMenu, NormalizedProduct

DIMENSION = 'pricing_competitiveness'


def _iqr_winsorized_mean(values: list[float]) -> float | None:
    """Mean of values after clipping outside [Q1-1.5*IQR, Q3+1.5*IQR] per RESEARCH Pattern 5."""
    if not values:
        return None
    if len(values) < 4:
        return fmean(values)
    q1, _, q3 = quantiles(values, n=4)
    iqr = q3 - q1
    lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
    kept = [v for v in values if lo <= v <= hi]
    return fmean(kept) if kept else fmean(values)


_PUNCT_RE = re.compile(r'[^a-z0-9 ]+')


def _name_key(p: NormalizedProduct) -> str | None:
    """Coarse name fingerprint for fallback matching when sizes are missing.

    Strips brand prefixes, punctuation, and common variant separators so
    "STIIIZY - Blue Dream | 1g Pod" and "Blue Dream Pod 1g" hash to the
    same bucket. Returns None when the name lacks alpha tokens.
    """
    if not p.name:
        return None
    name = p.name.lower()
    if p.brand:
        b = p.brand.lower()
        name = name.replace(b, ' ')
    name = _PUNCT_RE.sub(' ', name)
    tokens = [t for t in name.split() if len(t) > 2 and not t.isdigit()]
    if not tokens:
        return None
    return ' '.join(sorted(tokens[:3]))  # sort to make ordering-invariant


def score(
    menu: NormalizedMenu,
    cohort: list[NormalizedMenu],
    *,
    market_tier: str | None = None,
) -> DimensionResult:
    """Issue #288: ``market_tier`` defaults to None so legacy callers
    (and the 7 sibling dims that don't need it) keep their existing
    signature. When set to ``'saturated'``, below-cohort pricing is
    penalized harder than above-cohort - the cohort median in CA / OR /
    CO is bleeding margin, so matching it is matching a race-to-the-
    bottom, not a competitive position. Emerging / mature markets stay
    on the symmetric scoring.
    """
    if not menu.products:
        return DimensionResult(DIMENSION, 0.0, {'reason': 'empty_menu'})
    if not cohort:
        return DimensionResult(DIMENSION, 50.0, {'reason': 'empty_cohort'})

    # Primary index: (category, size) — same as before.
    cohort_size_prices: dict[tuple[str, str], list[float]] = defaultdict(list)
    # Fallback index 1: (category, name_key) — used when size is missing on
    # either side. Only populated for products with a usable name fingerprint.
    cohort_name_prices: dict[tuple[str, str], list[float]] = defaultdict(list)
    # Fallback index 2 (iter 29): plain category — when neither size nor
    # name match, compare to the category-level winsorized mean. Always
    # populated so we never end at 'no_matched_products' on a real cohort.
    cohort_cat_prices: dict[str, list[float]] = defaultdict(list)
    for m in cohort:
        for p in m.products:
            if p.price_cents is None:
                continue
            price = p.price_cents / 100.0
            if p.size:
                cohort_size_prices[(p.category, p.size)].append(price)
            nk = _name_key(p)
            if nk:
                cohort_name_prices[(p.category, nk)].append(price)
            cohort_cat_prices[p.category].append(price)

    size_bench = _benchmark_dict(cohort_size_prices)
    name_bench = _benchmark_dict(cohort_name_prices)
    cat_bench: dict[str, float] = {}
    for cat, prices in cohort_cat_prices.items():
        if len(prices) < 5:
            continue
        mean = _iqr_winsorized_mean(prices)
        if mean is not None:
            cat_bench[cat] = mean

    deltas: list[float] = []
    matched_size = 0
    matched_name = 0
    matched_category = 0
    unmatched = 0
    for p in menu.products:
        if p.price_cents is None:
            continue
        own_price = p.price_cents / 100.0
        bench: float | None = None
        if p.size and (p.category, p.size) in size_bench:
            bench = size_bench[(p.category, p.size)]
            matched_size += 1
        else:
            nk = _name_key(p)
            if nk and (p.category, nk) in name_bench:
                bench = name_bench[(p.category, nk)]
                matched_name += 1
            elif p.category in cat_bench:
                # Iter 29: category-level fallback. Down-weight the
                # comparison since two products in the same category can
                # legitimately differ in price by 5x (gummies vs cartridges
                # in 'edible'). Cap delta at ±20% so cat-level matches
                # don't dominate the per-SKU + per-size matches above.
                bench = cat_bench[p.category]
                matched_category += 1
        if bench is None or bench == 0:
            unmatched += 1
            continue
        # PR 5.2 (#168): flip sign so positive = home is MORE EXPENSIVE than
        # cohort, matching natural English and the independent computation
        # in improvements._pricing_card. Old formula 100 * (bench - own) / bench
        # gave positive = cheaper, opposite of the natural reading.
        delta_pct = 100.0 * (own_price - bench) / bench
        clip = 20.0 if matched_category and bench == cat_bench.get(p.category) else 50.0
        clipped = max(-clip, min(clip, delta_pct))
        deltas.append(clipped)

    matched = matched_size + matched_name + matched_category
    if not deltas:
        return DimensionResult(
            DIMENSION, 50.0,
            {
                'reason': 'no_matched_products',
                'cohort_size': len(cohort),
                'unmatched_count': unmatched,
            },
        )

    avg_delta = fmean(deltas)  # in [-50, 50]; positive = home expensive
    # PR 5.2 (#166, #182): symmetric scoring around parity by default.
    # Issue #288: in saturated markets the cohort median is a moving
    # target bleeding into a race-to-the-bottom (CA post-tax-stack, OR
    # oversupply), so matching it is matching the wrong thing. In
    # those markets, hold the floor instead of chasing the median. We penalize below-cohort 2x as
    # hard as above-cohort when market_tier='saturated'; emerging /
    # mature markets keep the symmetric slope so a premium positioning
    # window (12-24 months while supply scales) stays unpunished.
    # Concretely:
    #   tier=any        |avg_delta|=0     -> raw 50  (at parity)
    #   tier=saturated  avg_delta=-10     -> raw 20  (10% under cohort,
    #                                                 floor-leak penalty)
    #   tier=other      avg_delta=-10     -> raw 35  (symmetric path)
    #   tier=saturated  avg_delta=+10     -> raw 35  (holding above)
    is_saturated = (market_tier or '').lower() == 'saturated'
    if is_saturated and avg_delta < 0:
        # Floor-leak penalty: 2x the symmetric slope on the below-cohort side.
        raw = max(0.0, min(100.0, 50.0 - 3.0 * abs(avg_delta)))
    else:
        raw = max(0.0, min(100.0, 50.0 - 1.5 * abs(avg_delta)))
    return DimensionResult(
        DIMENSION,
        raw,
        {
            # PR 5.2 (#168): renamed from avg_delta_pct. Positive = home is
            # MORE EXPENSIVE than cohort; negative = home is CHEAPER.
            'avg_delta_pct_vs_cohort': round(avg_delta, 2),
            'matched_product_count': matched,
            'matched_by_size': matched_size,
            'matched_by_name': matched_name,
            'matched_by_category': matched_category,
            'unmatched_count': unmatched,
            'cohort_size': len(cohort),
            'benchmark_group_count_size': len(size_bench),
            'benchmark_group_count_name': len(name_bench),
            'benchmark_group_count_category': len(cat_bench),
            # Issue #288: surface whether the saturated-market floor-leak
            # penalty was applied so the per-dimension panel can explain
            # it instead of
            # leaving operators wondering why a below-cohort price scored
            # worse than parity.
            'saturated_floor_penalty_applied': bool(
                is_saturated and avg_delta < 0,
            ),
        },
    )


def _benchmark_dict(
    grouped_prices: dict[tuple[str, str], list[float]],
) -> dict[tuple[str, str], float]:
    out: dict[tuple[str, str], float] = {}
    for k, v in grouped_prices.items():
        if len(v) < 2:
            # Single observation isn't a useful benchmark — skip.
            continue
        mean = _iqr_winsorized_mean(v)
        if mean is not None:
            out[k] = mean
    return out
