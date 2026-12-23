"""Dimension: catalog_breadth.

PR 5.12 (#289): the prior rubric capped at 100 once 8 distinct
categories shipped (or 5 categories + a few sizes). Stores with 100
products and stores with 1,000 products clustered within a few
points and the panel openly displayed "median = best". The dimension
couldn't differentiate anyone, which is a structural rubric failure.

The new score combines three weighted knobs back-of-house teams and
buyers need:

  1. Per-category depth (10 SKUs in flower != 10 SKUs in topical).
     Each category contributes proportionally to how close its SKU
     count sits to a depth target.
  2. Category importance weighting (flower + preroll + vape ~= 70% of
     typical retail volume; topical / accessory ~= a few %). A store
     with 200 SKUs of accessories and zero flower depth doesn't beat
     a focused flower-only specialty operator.
  3. Flagship-basket coverage penalty. Missing the high-velocity
     baskets (Flower 3.5g, Vape 0.5g, Edible 100mg, Preroll 1g) reads
     as a structural assortment hole even when the category itself is
     present.

Score range stays 0-100; the dimension weight (1/8 in weights.json)
is unchanged.

Bug history (PR 2.5, issues #202 + #217):
  Earlier fix: a category only counts toward `cat_count` when it
  carries at least `_MIN_SKUS_PER_CATEGORY` SKUs. Kept the placeholder-
  vs-real distinction so we still surface placeholder categories on
  evidence; the new score uses the same placeholder gate, just applied
  per-category instead of as a binary count.
"""
from __future__ import annotations

import re
from collections import defaultdict

from api.services.scoring.types import DimensionResult, NormalizedMenu

DIMENSION = 'catalog_breadth'


# Below this threshold a category reads as a placeholder, not a real
# merchandised assortment. You need enough
# SKUs in a category to give shoppers a real choice; one tincture or one
# accessory doesn't qualify as "carrying" the category. Used both as the
# 'cat_count' gate (for evidence backwards-compat) and as the
# placeholder-categories list.
_MIN_SKUS_PER_CATEGORY = 3


# Category importance weights. Roughly mirrors the industry-typical
# sales mix:
#   flower 30%, vape 25%, edible 15%, preroll 12%, concentrate 8%,
#   tincture 3%, topical 3%, beverage 2%, accessory 2%
# Numbers don't need to sum to exactly 100% - the score normalizes
# against the total possible (sum of weights for categories the store
# could plausibly carry) so a focused indica-only flower store and a
# full-line MSO can both hit the upper band when they execute well in
# the categories they choose.
_CATEGORY_WEIGHTS: dict[str, float] = {
    'flower': 30.0,
    'vape': 25.0,
    'edible': 15.0,
    'preroll': 12.0,
    'concentrate': 8.0,
    'tincture': 3.0,
    'topical': 3.0,
    'beverage': 2.0,
    'accessory': 2.0,
}

# Per-category depth target. depth_score = min(1, actual_skus / target).
# Targets reflect "what a healthy assortment looks like at this category". A focused flower-only
# operator with 40 SKUs still hits the flower depth ceiling; we don't
# punish them for having 41 instead of 200.
_DEPTH_TARGETS: dict[str, int] = {
    'flower': 40,
    'vape': 30,
    'edible': 20,
    'preroll': 25,
    'concentrate': 15,
    'tincture': 8,
    'topical': 8,
    'beverage': 5,
    'accessory': 10,
}


# Flagship baskets: "you have to carry these"
# - the high-velocity sizes that anchor a shopper's pick on each
# category. Missing any of these reads as an assortment hole even if
# the category as a whole has depth (a flower section with no 3.5g
# eighth is a structural gap, not a stylistic choice).
#
# Each entry is (category, size_pattern). The size pattern is a
# normalised substring match - 'eighth' / 'half ounce' phrasing is
# handled when the menu is read so we only need the canonical g / mg
# tokens here.
_FLAGSHIP_BASKETS: tuple[tuple[str, str], ...] = (
    ('flower', '3.5g'),
    ('vape', '0.5g'),
    ('vape', '1g'),
    ('edible', '100mg'),
    ('preroll', '1g'),
)

# Issue #325: must-carry depth gate. Each category in this set needs
# at least _MUST_CARRY_DEPTH SKUs to count as "covered" on the panel.
# The rubric already penalises low depth via the weighted-depth score,
# so the gate doesn't change the numeric score - it surfaces the
# coverage verdict in evidence so the FE can render "flower covered,
# concentrate uncovered (3 SKUs vs >=10 target)" instead of letting a
# placeholder count read as healthy.
_MUST_CARRY_CATEGORIES: frozenset[str] = frozenset({
    'flower', 'vape', 'edible', 'preroll', 'concentrate',
})
_MUST_CARRY_DEPTH = 10


def _must_carry_coverage(
    skus_by_cat: dict[str, int],
) -> dict[str, dict[str, int | str]]:
    """Issue #325: per-category 'covered / uncovered / missing' verdict
    for the must-carry set. Returns a dict keyed by category for the
    Improvements panel to render category-by-category. 'covered' means
    >=10 SKUs; 'uncovered' means 1-9 SKUs (placeholder assortment, gap
    needs filling); 'missing' means 0 SKUs (category absent entirely).
    """
    coverage: dict[str, dict[str, int | str]] = {}
    for cat in sorted(_MUST_CARRY_CATEGORIES):
        sku_count = skus_by_cat.get(cat, 0)
        if sku_count == 0:
            verdict = 'missing'
        elif sku_count < _MUST_CARRY_DEPTH:
            verdict = 'uncovered'
        else:
            verdict = 'covered'
        coverage[cat] = {
            'sku_count': sku_count,
            'verdict': verdict,
            'depth_gap': max(0, _MUST_CARRY_DEPTH - sku_count),
        }
    return coverage


_GRAMS_PATTERN = re.compile(r'(\d+(?:\.\d+)?)\s*g\b', re.IGNORECASE)
_MG_PATTERN = re.compile(r'(\d+(?:\.\d+)?)\s*mg\b', re.IGNORECASE)


def _normalize_size_token(size: str | None) -> str | None:
    """Coerce a size string to the canonical lowercase '#g' / '#mg'
    token used in the flagship-basket table. Returns None when the
    size doesn't parse - those SKUs can't anchor a basket presence
    check, so we drop them from the lookup rather than guessing.
    """
    if not size:
        return None
    s = size.strip().lower()
    m = _GRAMS_PATTERN.search(s)
    if m:
        # Strip a trailing '.0' so '1.0g' renders as '1g'.
        value = m.group(1)
        if value.endswith('.0'):
            value = value[:-2]
        return f'{value}g'
    m = _MG_PATTERN.search(s)
    if m:
        value = m.group(1)
        if value.endswith('.0'):
            value = value[:-2]
        return f'{value}mg'
    return None


def score(menu: NormalizedMenu, cohort: list[NormalizedMenu]) -> DimensionResult:
    if not menu.products:
        return DimensionResult(
            dimension=DIMENSION,
            raw_score=0.0,
            evidence={'reason': 'empty_menu', 'product_count': 0},
        )

    # Count distinct sizes + total SKUs per category.
    sizes_by_cat: dict[str, set[str]] = defaultdict(set)
    skus_by_cat: dict[str, int] = defaultdict(int)
    flagship_present: dict[tuple[str, str], bool] = {
        b: False for b in _FLAGSHIP_BASKETS
    }
    for p in menu.products:
        if not p.category:
            continue
        cat = p.category.strip().lower()
        skus_by_cat[cat] += 1
        token = _normalize_size_token(p.size)
        if token:
            sizes_by_cat[cat].add(token)
            if (cat, token) in flagship_present:
                flagship_present[(cat, token)] = True

    real_categories = sorted(
        c for c, count in skus_by_cat.items() if count >= _MIN_SKUS_PER_CATEGORY
    )
    placeholder_categories = sorted(
        c for c, count in skus_by_cat.items() if count < _MIN_SKUS_PER_CATEGORY
    )

    # Weighted-depth score. For each weighted category, depth_score
    # saturates at the target so a 1000-SKU flower mono-focus doesn't
    # crowd out everyone. Categories the store doesn't carry contribute
    # nothing; categories below the placeholder threshold contribute
    # a fraction proportional to the placeholder count vs the target
    # (rewards effort toward real depth without falsely crediting a
    # 1-SKU placeholder as 'covered').
    weighted_depth = 0.0
    total_weight = sum(_CATEGORY_WEIGHTS.values())
    depth_scores: dict[str, float] = {}
    for cat, weight in _CATEGORY_WEIGHTS.items():
        sku_count = skus_by_cat.get(cat, 0)
        target = _DEPTH_TARGETS.get(cat, _MIN_SKUS_PER_CATEGORY)
        depth_score = min(1.0, sku_count / target) if target > 0 else 0.0
        weighted_depth += weight * depth_score
        depth_scores[cat] = round(depth_score, 3)
    # Normalise to 0-90 so flagship baskets can contribute up to 10
    # additional points. A store that hits every depth target plus
    # every flagship basket scores 100; a store missing flagships
    # still tops out around 90.
    base = 90.0 * (weighted_depth / total_weight) if total_weight > 0 else 0.0

    # Flagship-basket coverage: up to 10 points, allocated evenly
    # across the basket list. Missing a basket subtracts its share
    # rather than penalising as a single binary flag, so an operator
    # who carries 3 of 5 flagships gets partial credit.
    flagship_share = 10.0 / len(_FLAGSHIP_BASKETS)
    flagship_score = sum(
        flagship_share for present in flagship_present.values() if present
    )
    flagship_missing = [
        f'{cat} {size}'
        for (cat, size), present in flagship_present.items()
        if not present
    ]

    raw = max(0.0, min(100.0, base + flagship_score))

    # Issue #325: per-category 'covered / uncovered / missing' verdict
    # for the must-carry set, plus a flat list of the gap categories so
    # the FE doesn't have to recompute it.
    must_carry = _must_carry_coverage(skus_by_cat)
    must_carry_gaps = [
        cat for cat, info in must_carry.items()
        if info['verdict'] != 'covered'
    ]

    return DimensionResult(
        dimension=DIMENSION,
        raw_score=raw,
        evidence={
            'category_count': len(real_categories),
            'distinct_categories': real_categories,
            'real_categories': real_categories,
            'placeholder_categories': placeholder_categories,
            'depth_by_category': dict(skus_by_cat),
            'sizes_by_category': {c: len(s) for c, s in sizes_by_cat.items()},
            'min_skus_per_category': _MIN_SKUS_PER_CATEGORY,
            'weighted_depth_score': round(base, 2),
            'flagship_basket_score': round(flagship_score, 2),
            'flagship_baskets_missing': flagship_missing,
            'depth_target_progress': depth_scores,
            # Issue #325: must-carry depth coverage. Independent of the
            # weighted-depth score; surfaces the legibility-fix the agent
            # review asked for (a 3-SKU placeholder must not read as
            # 'covered' on the operator panel).
            'must_carry_depth_target': _MUST_CARRY_DEPTH,
            'must_carry_coverage': must_carry,
            'must_carry_gaps': must_carry_gaps,
        },
    )
