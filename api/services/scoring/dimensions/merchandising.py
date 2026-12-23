"""Dimension: merchandising. Brand presence + brand variety + THC band coverage (D-06)."""
from __future__ import annotations

from api.services.scoring.types import DimensionResult, NormalizedMenu

DIMENSION = 'merchandising'


def score(menu: NormalizedMenu, cohort: list[NormalizedMenu]) -> DimensionResult:
    if not menu.products:
        return DimensionResult(
            dimension=DIMENSION,
            raw_score=0.0,
            evidence={'reason': 'empty_menu', 'product_count': 0},
        )

    total = len(menu.products)

    # 40% weight: % of products with brand populated (not null, not 'unknown')
    branded = sum(
        1 for p in menu.products
        if p.brand and p.brand.strip().lower() not in ('', 'unknown', 'n/a', 'none')
    )
    branded_ratio = branded / total
    branded_score = 100.0 * branded_ratio

    # 30% weight: distinct brand count / max(8, len(products) / 5) capped at 1.0 × 100
    distinct_brands = {p.brand for p in menu.products if p.brand}
    brand_count = len(distinct_brands)
    denom = max(8.0, total / 5.0)
    variety_score = min(1.0, brand_count / denom) * 100.0

    # 30% weight: THC band coverage (low <15, mid 15-25, high >25)
    bands = {'low': False, 'mid': False, 'high': False}
    for p in menu.products:
        if p.thc_pct is None:
            continue
        if p.thc_pct < 15:
            bands['low'] = True
        elif p.thc_pct <= 25:
            bands['mid'] = True
        else:
            bands['high'] = True
    covered = sum(1 for v in bands.values() if v)
    # 100 if all 3 covered, -33 per missing band: 3→100, 2→67, 1→33, 0→0.
    thc_score = 100.0 * covered / 3.0

    raw = 0.4 * branded_score + 0.3 * variety_score + 0.3 * thc_score
    return DimensionResult(
        dimension=DIMENSION,
        raw_score=raw,
        evidence={
            'brand_count': brand_count,
            'branded_ratio': round(branded_ratio, 3),
            'thc_band_coverage': [k for k, v in bands.items() if v],
            'branded_score': round(branded_score, 2),
            'variety_score': round(variety_score, 2),
            'thc_score': round(thc_score, 2),
        },
    )
