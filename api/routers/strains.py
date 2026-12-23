"""GET /api/strains — cursor + ?search + ?classification; nested terpenes + attributes.

Plan 29-14 (D-29-14-03): adds `/api/strains/top` — top 100 strains by
product attachment count, count DESC then name ASC. Feeds the catalog
strain-filter combobox default list.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from api.cursor import decode_cursor, encode_cursor
from api.db import get_pool
from api.schemas import AttributeOut, PaginatedStrains, StrainOut, TerpeneOut
from api.services.sql_helpers import WhereBuilder

router = APIRouter()


@router.get('/api/strains/top', response_model=PaginatedStrains)
async def list_top_strains(
    limit: int = Query(100, ge=1, le=500),
    pool=Depends(get_pool),
) -> PaginatedStrains:
    """D-29-14-03 — top N strains by product attachment count.

    Returned count-sorted so callers can later display top-N slices; the
    catalog combobox re-sorts alphabetically client-side.

    Plan 29-14 v4 perf: same pattern as /api/brands/top — compute counts
    first in a CTE so the heavy aggregation scans the products index, then
    join back to strains for the metadata columns. Old GROUP BY across
    all strains × all products was ~60s.
    """
    sql = '''
        WITH strain_counts AS (
            SELECT strain_id, COUNT(*) AS product_count
            FROM products
            WHERE strain_id IS NOT NULL
            GROUP BY strain_id
            ORDER BY product_count DESC
            LIMIT $1
        )
        SELECT s.id, s.name, s.description,
               cls.name AS classification_name,
               br.name AS breeder_name,
               sc.product_count
        FROM strain_counts sc
        JOIN strains s ON s.id = sc.strain_id
        LEFT JOIN classifications cls ON cls.id = s.classification_id
        LEFT JOIN breeders br ON br.id = s.breeder_id
        ORDER BY sc.product_count DESC, lower(s.name), s.id
    '''
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, limit)

    data = [
        StrainOut(
            id=r['id'],
            name=r['name'],
            description=r.get('description'),
            classification_name=r.get('classification_name'),
            breeder_name=r.get('breeder_name'),
            terpenes=[],
            attributes=[],
        )
        for r in rows
    ]
    return PaginatedStrains(data=data, next_cursor=None, has_more=False, total=len(data))


@router.get('/api/strains', response_model=PaginatedStrains)
async def list_strains(
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    classification: str | None = None,
    pool=Depends(get_pool),
) -> PaginatedStrains:
    wb = WhereBuilder()
    if search:
        # ILIKE prefix/substring match — more forgiving than plainto_tsquery
        # for short typeahead queries like "bl" or "gel".
        wb.add('s.name ILIKE {}', f'%{search}%')
    if classification:
        wb.add('cls.name = {}', classification)
    if cursor:
        c = decode_cursor(cursor)
        wb.add('(s.name, s.id) > ({}, {})', c['name'], c['id'])

    where, args = wb.build()
    order = 'ORDER BY lower(s.name), s.id'

    sql = f'''
        SELECT s.id, s.name, s.description,
               cls.name AS classification_name,
               br.name AS breeder_name
        FROM strains s
        LEFT JOIN classifications cls ON cls.id = s.classification_id
        LEFT JOIN breeders br ON br.id = s.breeder_id
        {where}
        {order}
        LIMIT {limit + 1}
    '''

    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    has_more = len(rows) > limit
    rows = rows[:limit]

    ids = [r['id'] for r in rows]
    terp_by_sid: dict[str, list[TerpeneOut]] = {}
    attr_by_sid: dict[str, list[AttributeOut]] = {}
    if ids:
        async with pool.acquire() as conn:
            trows = await conn.fetch(
                '''
                SELECT stj.strain_id, t.name, stj.percentage
                FROM strain_terpene_joins stj
                JOIN terpenes t ON t.id = stj.terpene_id
                WHERE stj.strain_id = ANY($1::text[])
                ''',
                ids,
            )
            arows = await conn.fetch(
                '''
                SELECT saj.strain_id, a.name, ac.name AS category
                FROM strain_attribute_joins saj
                JOIN attributes a ON a.id = saj.attribute_id
                JOIN attribute_categories ac ON ac.id = a.attribute_category_id
                WHERE saj.strain_id = ANY($1::text[])
                ''',
                ids,
            )
        for r in trows:
            terp_by_sid.setdefault(r['strain_id'], []).append(
                TerpeneOut(name=r['name'], percentage=r.get('percentage'))
            )
        for r in arows:
            attr_by_sid.setdefault(r['strain_id'], []).append(
                AttributeOut(name=r['name'], category=r['category'])
            )

    data = [
        StrainOut(
            id=r['id'],
            name=r['name'],
            description=r.get('description'),
            classification_name=r.get('classification_name'),
            breeder_name=r.get('breeder_name'),
            terpenes=terp_by_sid.get(r['id'], []),
            attributes=attr_by_sid.get(r['id'], []),
        )
        for r in rows
    ]

    next_cursor = None
    if has_more and data:
        last = rows[-1]
        next_cursor = encode_cursor({'name': last['name'], 'id': last['id']})

    return PaginatedStrains(
        data=data,
        next_cursor=next_cursor,
        has_more=has_more,
        total=None,
    )
