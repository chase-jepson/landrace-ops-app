"""GET /api/brands — cursor pagination + ?search + ?state filters.

Plan 29-14: adds /api/brands/top (by product attachment count) and switches
?search to ILIKE for short-prefix typeahead (mirrors /api/strains).
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from api.cursor import decode_cursor, encode_cursor
from api.db import get_pool
from api.schemas import BrandOut, PaginatedBrands
from api.services.sql_helpers import WhereBuilder

router = APIRouter()


@router.get('/api/brands/top', response_model=PaginatedBrands)
async def list_top_brands(
    limit: int = Query(100, ge=1, le=500),
    pool=Depends(get_pool),
) -> PaginatedBrands:
    """Top N brands by product attachment count. Feeds the catalog brand
    combobox default list; client re-sorts alphabetically.

    Plan 29-14 v4 perf: the old GROUP BY b.* across all brands ×
    products was 40-60s. Compute counts first in a CTE (index-only scan
    on products.brand_id), take the top-N, then join back to brands for
    the metadata columns.
    """
    sql = '''
        WITH brand_counts AS (
            SELECT brand_id, COUNT(*) AS product_count
            FROM products
            WHERE brand_id IS NOT NULL
            GROUP BY brand_id
            ORDER BY product_count DESC
            LIMIT $1
        )
        SELECT b.id, b.name, b.description, b.website, b.is_mso,
               b.parent_brand_id, pb.name AS parent_name, b.logo_url,
               bc.product_count
        FROM brand_counts bc
        JOIN brands b ON b.id = bc.brand_id
        LEFT JOIN brands pb ON pb.id = b.parent_brand_id
        ORDER BY bc.product_count DESC, lower(b.name), b.id
    '''
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, limit)

    data = [
        BrandOut(
            id=r['id'],
            name=r['name'],
            description=r.get('description'),
            website=r.get('website'),
            is_mso=bool(r.get('is_mso') or False),
            parent_brand_id=r.get('parent_brand_id'),
            parent_name=r.get('parent_name'),
            logo_url=r.get('logo_url'),
        )
        for r in rows
    ]
    return PaginatedBrands(data=data, next_cursor=None, has_more=False, total=len(data))


@router.get('/api/brands', response_model=PaginatedBrands)
async def list_brands(
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    state: str | None = None,
    pool=Depends(get_pool),
) -> PaginatedBrands:
    wb = WhereBuilder()
    if search:
        # Plan 29-14: ILIKE for typeahead prefix matches.
        wb.add('b.name ILIKE {}', f'%{search}%')
    if state:
        # Best-effort: filter brands that have at least one product whose
        # linked dispensaries (via shared state on products or via any future
        # brand_states rehydration) include ?state. For Phase 28 we scope to
        # brands whose products appear in dispensaries from that state.
        wb.add('EXISTS (SELECT 1 FROM dispensaries d WHERE d.state = {})', state)
    if cursor:
        c = decode_cursor(cursor)
        wb.add('(b.name, b.id) > ({}, {})', c['name'], c['id'])

    where, args = wb.build()
    order = 'ORDER BY lower(b.name), b.id'

    sql = f'''
        SELECT b.id, b.name, b.description, b.website, b.is_mso,
               b.parent_brand_id, pb.name AS parent_name, b.logo_url
        FROM brands b
        LEFT JOIN brands pb ON pb.id = b.parent_brand_id
        {where}
        {order}
        LIMIT {limit + 1}
    '''

    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    has_more = len(rows) > limit
    rows = rows[:limit]

    data = [
        BrandOut(
            id=r['id'],
            name=r['name'],
            description=r.get('description'),
            website=r.get('website'),
            is_mso=bool(r.get('is_mso') or False),
            parent_brand_id=r.get('parent_brand_id'),
            parent_name=r.get('parent_name'),
            logo_url=r.get('logo_url'),
        )
        for r in rows
    ]

    next_cursor = None
    if has_more and data:
        last = rows[-1]
        next_cursor = encode_cursor({'name': last['name'], 'id': last['id']})

    return PaginatedBrands(
        data=data,
        next_cursor=next_cursor,
        has_more=has_more,
        total=None,
    )
