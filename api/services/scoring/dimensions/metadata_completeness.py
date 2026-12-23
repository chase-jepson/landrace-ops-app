"""Dimension: metadata_completeness. % of products with name+brand+category+size+price populated (D-06).

Issue #122 (#123 carry-over): "missing brand" only counts products with no
brand at all (null/empty/whitespace) — operator-entered but unverified
brands are NOT considered missing. "Missing size" only counts products
where size is applicable (flower, pre-rolls, concentrate, edibles, etc.) —
accessories, apparel, devices, batteries, paraphernalia are excluded from
both the numerator and denominator for size.

Total / completeness denominator stays the full menu so operators see
real coverage; per-field missing counts are scoped to applicable
products only, so the surfaced "X missing size" / "Y missing brand"
numbers reflect actionable gaps rather than meaningless ones.
"""
from __future__ import annotations

from api.services.scoring.applicability import (
    is_brand_applicable,
    is_size_applicable,
)
from api.services.scoring.types import DimensionResult, NormalizedMenu

DIMENSION = 'metadata_completeness'

# Core fields required for a product to count as "complete".
_CORE_FIELDS = ('name', 'brand', 'category', 'size', 'price_cents')


def score(menu: NormalizedMenu, cohort: list[NormalizedMenu]) -> DimensionResult:
    if not menu.products:
        return DimensionResult(
            dimension=DIMENSION,
            raw_score=0.0,
            evidence={'reason': 'empty_menu', 'product_count': 0},
        )

    complete_count = 0
    missing_by_field: dict[str, int] = {f: 0 for f in _CORE_FIELDS}
    for p in menu.products:
        values = {
            'name': p.name if p.name and p.name.strip() else None,
            'brand': p.brand if p.brand and p.brand.strip() else None,
            'category': p.category if p.category and p.category.strip() else None,
            'size': p.size if p.size and p.size.strip() else None,
            'price_cents': p.price_cents,
        }
        # Issue #123: size doesn't apply to accessories/apparel/devices.
        # When size is null AND the product is in a non-size-applicable
        # category, don't increment missing_by_field['size'] AND don't
        # block "complete" status on the size field.
        size_applies = is_size_applicable(p.category)
        if not size_applies:
            # Accept missing size for these products without penalty.
            values['size'] = values['size'] or 'n/a'

        # Issue #122: brand is always applicable but the strict null/empty
        # check above already captures "no brand attribution" without
        # punishing unverified-but-present brand strings. The
        # is_brand_applicable predicate exists as a hook for future
        # category-based exceptions.
        if not is_brand_applicable(p.category):
            values['brand'] = values['brand'] or 'n/a'

        if all(v is not None for v in values.values()):
            complete_count += 1
        else:
            for f, v in values.items():
                if v is None:
                    # Don't count size as missing for non-applicable
                    # categories (already short-circuited above), and
                    # don't count brand as missing if applicability says
                    # so. The defensive belt is here in case the values
                    # dict mutation flow above changes later.
                    if f == 'size' and not size_applies:
                        continue
                    if f == 'brand' and not is_brand_applicable(p.category):
                        continue
                    missing_by_field[f] += 1

    total = len(menu.products)
    raw = 100.0 * complete_count / total
    return DimensionResult(
        dimension=DIMENSION,
        raw_score=raw,
        evidence={
            'complete_count': complete_count,
            'total': total,
            'missing_by_field': missing_by_field,
        },
    )
