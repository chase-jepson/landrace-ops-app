"""Dimension: content_quality. % of products with description >= 50 chars and non-placeholder (D-06)."""
from __future__ import annotations

from api.services.scoring.types import DimensionResult, NormalizedMenu

DIMENSION = 'content_quality'

_PLACEHOLDER_PATTERNS = ('lorem', 'tbd', 'coming soon', 'no description')
_MIN_LENGTH = 50


def score(menu: NormalizedMenu, cohort: list[NormalizedMenu]) -> DimensionResult:
    if not menu.products:
        return DimensionResult(
            dimension=DIMENSION,
            raw_score=0.0,
            evidence={'reason': 'empty_menu', 'product_count': 0},
        )

    good_count = 0
    placeholder_hits = 0
    total_len = 0
    described_count = 0
    for p in menu.products:
        desc = (p.description or '').strip()
        if not desc:
            continue
        total_len += len(desc)
        described_count += 1
        low = desc.lower()
        is_placeholder = any(pat in low for pat in _PLACEHOLDER_PATTERNS)
        if is_placeholder:
            placeholder_hits += 1
        if len(desc) >= _MIN_LENGTH and not is_placeholder:
            good_count += 1

    total = len(menu.products)
    raw = 100.0 * good_count / total
    avg_len = (total_len / described_count) if described_count else 0.0
    return DimensionResult(
        dimension=DIMENSION,
        raw_score=raw,
        evidence={
            'good_content_count': good_count,
            'total': total,
            'avg_desc_length': round(avg_len, 2),
            'placeholder_hits': placeholder_hits,
        },
    )
