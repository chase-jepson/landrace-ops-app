"""Menu CSV rows to the NormalizedMenu that the scoring engine reads."""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.menu_ingest.canonical import REQUIRED_FIELDS, Mapping
from api.services.menu_ingest.categories import category_for
from api.services.menu_ingest.values import canonicalize_size, parse_price_cents
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def csv_rows_to_menu(
    rows: list[dict[str, str]],
    mappings: list[Mapping],
    dispensary_id: str,
) -> NormalizedMenu:
    header_by_canonical = {
        m.canonical: m.source_header
        for m in mappings
        if m.source_header
    }
    products: list[NormalizedProduct] = []
    for row in rows:
        values = {
            canonical: (row.get(header, '') or '').strip()
            for canonical, header in header_by_canonical.items()
        }
        if not all(values.get(field) for field in REQUIRED_FIELDS):
            continue
        price_cents = parse_price_cents(values.get('price', ''))
        if price_cents is None:
            continue
        category = category_for(values['category'])
        products.append(NormalizedProduct(
            id=None,
            name=values['name'],
            brand=values.get('brand') or None,
            category=category,
            size=canonicalize_size(values.get('size') or '', category),
            price_cents=price_cents,
            thc_pct=_parse_float(values.get('thc')),
            description=values.get('description') or None,
            image_url=values.get('image_url') or None,
            in_stock=None,
        ))
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
        last_menu_update_at=None,
    )


def _parse_float(value) -> float | None:
    if value is None or value == '':
        return None
    try:
        return float(str(value).replace('%', '').strip())
    except (TypeError, ValueError):
        return None
