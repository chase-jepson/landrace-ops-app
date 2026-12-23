"""Per-improvement CSV exports for the market-scan report (issue #130).

Each ImprovementCard surfaces a gap (missing brand, missing image,
short descriptions, etc.). Operators want a downloadable list of the
specific SKUs affected so they can hand it to a data-entry teammate.

This module takes a persisted ``home_products`` list (see
``executor._home_products_for_export``) plus an improvement-card dict
and returns CSV bytes. The mapping from card to gap predicate lives in
``GAP_PREDICATES`` keyed by the card's ``dimension`` field — when no
predicate matches, the API returns 404 so the UI hides the button.
"""
from __future__ import annotations

import csv
import io
from collections.abc import Callable, Iterable

# Threshold used by the content-quality scorer (60 chars). A product with
# a description shorter than this is flagged as "short description."
_SHORT_DESC_THRESHOLD = 60

# Each predicate takes a single product dict and returns True iff the
# product is in the affected set for that gap kind.
GapPredicate = Callable[[dict], bool]


def _missing_size(p: dict) -> bool:
    return not (p.get('size') or '').strip()


def _missing_brand(p: dict) -> bool:
    return not (p.get('brand') or '').strip()


def _missing_image(p: dict) -> bool:
    return not p.get('has_image')


def _short_description(p: dict) -> bool:
    return int(p.get('description_len') or 0) < _SHORT_DESC_THRESHOLD


# Categories where THC% as a percentage is the standard disclosure.
# Mirrors compliance_signals._THC_PCT_CATEGORIES; PR 2.6 (#158) made the
# rubric category-aware so the exporter shouldn't list edibles SKUs as
# "missing THC%" when the rubric no longer counts them as gaps.
_THC_PCT_CATEGORIES = frozenset({
    'flower',
    'pre-roll', 'preroll', 'pre-rolls', 'prerolls',
    'vape', 'vapes', 'vape cartridge', 'vape cartridges',
    'vape disposable', 'vape disposables',
    'concentrate', 'concentrates', 'dab', 'dabs',
})


def _missing_thc(p: dict) -> bool:
    cat = (p.get('category') or '').strip().lower()
    # Issue #319 / #293: keep this predicate in lock-step with the
    # scoring denominator so the CSV row count matches the action-card
    # 'X of Y' number. The two valid disclosure paths are:
    #   - THC% on flower / vape / concentrate / preroll, minus vape
    #     hardware which has zero cannabinoid content
    #   - mg-per-serving on edibles / tinctures / beverages
    from api.services.scoring.dimensions.compliance_signals import (
        _MG_DOSE_PATTERN,
        _MG_DOSED_CATEGORIES,
        _VAPE_HARDWARE_PATTERN,
    )

    name = (p.get('name') or '').strip()
    if cat in _THC_PCT_CATEGORIES:
        if name and _VAPE_HARDWARE_PATTERN.search(name):
            return False
        return p.get('thc_pct') in (None, 0, 0.0)
    if cat in _MG_DOSED_CATEGORIES:
        haystack = ' '.join(filter(None, [name, p.get('description') or '']))
        return not (haystack and _MG_DOSE_PATTERN.search(haystack))
    return False


def _missing_price(p: dict) -> bool:
    return p.get('price_cents') in (None, 0)


GAP_PREDICATES: dict[str, GapPredicate] = {
    'metadata_completeness:size': _missing_size,
    'metadata_completeness:brand': _missing_brand,
    'polish_hygiene:image': _missing_image,
    'content_quality:description': _short_description,
    'compliance_signals:thc': _missing_thc,
    'pricing_competitiveness:price': _missing_price,
}


def gap_kind_for_card(card: dict) -> str | None:
    """Pick a CSV-export gap kind for an improvement card.

    Returns None when the card describes an aggregate / strategic action
    that can't be reduced to a per-SKU list (e.g. "run a category
    audit"). The UI uses None to hide the Download CSV button.
    """
    dim = (card or {}).get('dimension')
    title = ((card or {}).get('title') or '').lower()
    if dim == 'metadata_completeness':
        if 'size' in title or 'weight' in title:
            return 'metadata_completeness:size'
        if 'brand' in title:
            return 'metadata_completeness:brand'
        # Generic metadata cards land on size by default — that's the
        # most common gap and pairs with the card copy.
        return 'metadata_completeness:size'
    if dim == 'polish_hygiene':
        return 'polish_hygiene:image'
    if dim == 'content_quality':
        return 'content_quality:description'
    if dim == 'compliance_signals':
        return 'compliance_signals:thc'
    if dim == 'pricing_competitiveness':
        # Pricing cards are usually category-level commentary; we expose
        # a CSV of products with no price as a defensive fallback.
        return 'pricing_competitiveness:price'
    return None


def filter_affected(products: Iterable[dict], gap_kind: str) -> list[dict]:
    pred = GAP_PREDICATES.get(gap_kind)
    if pred is None:
        return []
    return [p for p in products if pred(p)]


def render_csv(products: list[dict], *, gap_kind: str) -> bytes:
    """Render a CSV with the same columns regardless of gap_kind.

    The "Gap" column makes it clear which check flagged each row when
    operators batch-process multiple CSVs in one spreadsheet.
    """
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        'product_id', 'name', 'brand', 'category', 'size',
        'price_cents', 'thc_pct', 'gap',
    ])
    for p in products:
        writer.writerow([
            p.get('id') or '',
            p.get('name') or '',
            p.get('brand') or '',
            p.get('category') or '',
            p.get('size') or '',
            p.get('price_cents') if p.get('price_cents') is not None else '',
            p.get('thc_pct') if p.get('thc_pct') is not None else '',
            gap_kind,
        ])
    return buf.getvalue().encode('utf-8')
