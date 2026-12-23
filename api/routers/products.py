"""GET /api/products with cursor pagination, FTS search, and D-15 filters.

Shape: D-24 FLAT — brand_id / brand_name / category_id / category_name / etc.
No nested ``{brand: {...}}`` objects anywhere. The shape is
frozen by ``api/tests/test_c2_parity.py``.

Cursor form is RESEARCH Pattern 4 — verified tuple comparison:
``(p.name, p.id) > ($N-1, $N)``.

Plan 29-14 (D-29-14-01/02/08): adds `sort_by` enum, `strain` filter, and
offset pagination. When `offset` is provided the route returns `total` from
a second COUNT(*) and skips the cursor path. Cursor path is unchanged so
older clients keep working.
"""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query

from api.cursor import decode_cursor, encode_cursor
from api.db import get_pool
from api.schemas import PaginatedProducts, ProductDetailOut, ProductOut
from api.services.sql_helpers import WhereBuilder

router = APIRouter()
log = logging.getLogger(__name__)


# D-29-14-01: preset sort clauses.
# Plan 29-14 Option D: default sort uses denormalized sort_*_lower columns
# on products so the composite index idx_products_default_sort gives us an
# index-only scan (cost 0.42..1.14 for LIMIT 23 vs 7s seq-sort before).
_SORT_CLAUSES: dict[str, str] = {
    'default': (
        'ORDER BY p.sort_category_lower NULLS LAST, '
        'p.sort_brand_lower NULLS LAST, '
        'p.sort_name_lower, p.id'
    ),
    'name': 'ORDER BY p.sort_name_lower, p.id',
    'name_desc': 'ORDER BY p.sort_name_lower DESC, p.id DESC',
    'newest': 'ORDER BY p.id DESC',
}


@router.get('/api/products', response_model=PaginatedProducts)
async def list_products(
    cursor: str | None = None,
    offset: int | None = Query(None, ge=0),
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    category: list[str] = Query(default=[]),
    subcategory: list[str] = Query(default=[]),
    classification: list[str] = Query(default=[]),
    brand: list[str] = Query(default=[]),
    strain: list[str] = Query(default=[]),
    state: str | None = None,
    sort_by: str = Query('default'),
    pool=Depends(get_pool),
) -> PaginatedProducts:
    """Plan 29-14: category/subcategory/classification/brand/strain all accept
    repeated query params (e.g. `?brand=Acme&brand=Dope`). Single-value
    callers keep working — FastAPI coerces `?brand=X` into `['X']`.
    """
    if sort_by not in _SORT_CLAUSES:
        raise HTTPException(
            status_code=422,
            detail=f"sort_by must be one of {sorted(_SORT_CLAUSES)}",
        )

    wb = WhereBuilder()
    user_filter_count = 0

    # Search must be first so its placeholder lands at $1 — the ORDER BY
    # below references $1 directly to feed plainto_tsquery for ranking.
    if search:
        wb.add("p.search_tsv @@ plainto_tsquery('english', {})", search)
        user_filter_count += 1
    if category:
        wb.add('c.name = ANY({})', category)
        user_filter_count += 1
    if subcategory:
        wb.add('sc.name = ANY({})', subcategory)
        user_filter_count += 1
    if classification:
        wb.add('cls.name = ANY({})', classification)
        user_filter_count += 1
    if brand:
        wb.add('b.name = ANY({})', brand)
        user_filter_count += 1
    if strain:
        wb.add('s.name = ANY({})', strain)
        user_filter_count += 1
    if state:
        wb.add(
            'EXISTS (SELECT 1 FROM dispensaries d '
            'JOIN products p2 ON p2.brand_id = p.brand_id '
            'WHERE d.state = {} AND p2.id = p.id)',
            state,
        )
        user_filter_count += 1

    use_offset = offset is not None

    # Pattern 4 cursor — VERIFIED tuple form from RESEARCH.md lines 572-585.
    # Skipped when offset mode is active (D-29-14-08).
    if cursor and not use_offset:
        c = decode_cursor(cursor)
        wb.add('(p.name, p.id) > ({}, {})', c['name'], c['id'])

    where, args = wb.build()

    if search:
        order = (
            "ORDER BY ts_rank_cd(p.search_tsv, "
            "plainto_tsquery('english', $1)) DESC, p.id DESC"
        )
    else:
        order = _SORT_CLAUSES[sort_by]

    if use_offset:
        sql = f'''
            SELECT p.id, p.name, p.description, p.image_url, p.amount, p.uom,
                   p.brand_id, b.name AS brand_name,
                   p.strain_id, s.name AS strain_name,
                   p.category_id, c.name AS category_name,
                   p.subcategory_id, sc.name AS subcategory_name,
                   p.classification_id, cls.name AS classification_name
            FROM products p
            LEFT JOIN brands b ON p.brand_id = b.id
            LEFT JOIN strains s ON p.strain_id = s.id
            LEFT JOIN categories c ON p.category_id = c.id
            LEFT JOIN subcategories sc ON p.subcategory_id = sc.id
            LEFT JOIN classifications cls ON p.classification_id = cls.id
            {where}
            {order}
            LIMIT {limit} OFFSET {offset}
        '''
        # Plan 29-14 perf: paired with the FK indexes added in
        # supabase/migrations/20260422120000_products_filter_indexes.sql so
        # COUNT(*) is now an index-only scan even with multi-value WHERE.
        count_sql = f'''
            SELECT COUNT(*) FROM products p
            LEFT JOIN brands b ON p.brand_id = b.id
            LEFT JOIN strains s ON p.strain_id = s.id
            LEFT JOIN categories c ON p.category_id = c.id
            LEFT JOIN subcategories sc ON p.subcategory_id = sc.id
            LEFT JOIN classifications cls ON p.classification_id = cls.id
            {where}
        '''
    else:
        sql = f'''
            SELECT p.id, p.name, p.description, p.image_url, p.amount, p.uom,
                   p.brand_id, b.name AS brand_name,
                   p.strain_id, s.name AS strain_name,
                   p.category_id, c.name AS category_name,
                   p.subcategory_id, sc.name AS subcategory_name,
                   p.classification_id, cls.name AS classification_name
            FROM products p
            LEFT JOIN brands b ON p.brand_id = b.id
            LEFT JOIN strains s ON p.strain_id = s.id
            LEFT JOIN categories c ON p.category_id = c.id
            LEFT JOIN subcategories sc ON p.subcategory_id = sc.id
            LEFT JOIN classifications cls ON p.classification_id = cls.id
            {where}
            {order}
            LIMIT {limit + 1}
        '''

    import asyncio

    total: int | None = None
    if use_offset:
        # Plan 29-14 perf: SELECT + COUNT run in parallel on separate
        # connections so total latency = max(select, count). The unfiltered
        # COUNT(*) still scans every row (7s); swap it for an instant
        # pg_class.reltuples read when there are no WHERE clauses — the
        # exact total is approximate here, but the user experience is
        # dramatically faster for the default browse.
        has_filters = user_filter_count > 0
        if has_filters:
            count_query = count_sql
        else:
            count_query = (
                "SELECT reltuples::bigint FROM pg_class "
                "WHERE relname = 'products'"
            )

        async def _fetch():
            async with pool.acquire() as c:
                return await c.fetch(sql, *args)

        async def _count():
            async with pool.acquire() as c:
                if has_filters:
                    return await c.fetchval(count_query, *args)
                return await c.fetchval(count_query)

        # Phase 2.1 H-1: return_exceptions=True so a count failure doesn't
        # nuke the whole response (and so the row-fetch coroutine can't
        # leak a connection while gather propagates a sibling's exception).
        # The row fetch IS the response — re-raise on its failure. The
        # count is supplemental — degrade to None on failure.
        rows_result, count_result = await asyncio.gather(
            _fetch(), _count(), return_exceptions=True,
        )
        if isinstance(rows_result, BaseException):
            raise rows_result
        rows = rows_result
        if isinstance(count_result, BaseException):
            log.warning(
                'list_products: count query failed, returning total=None: %s',
                count_result,
            )
            total = None
        else:
            total = int(count_result) if count_result is not None else None
    else:
        async with pool.acquire() as conn:
            rows = await conn.fetch(sql, *args)

    if use_offset:
        has_more = (offset + len(rows)) < (total or 0)
    else:
        has_more = len(rows) > limit
        rows = rows[:limit]

    data = [
        ProductOut(
            id=r['id'],
            name=r['name'],
            description=r.get('description'),
            image_url=r.get('image_url'),
            amount=r.get('amount'),
            uom=r.get('uom'),
            brand_id=r.get('brand_id'),
            brand_name=r.get('brand_name'),
            strain_id=r.get('strain_id'),
            strain_name=r.get('strain_name'),
            category_id=r.get('category_id'),
            category_name=r.get('category_name'),
            subcategory_id=r.get('subcategory_id'),
            subcategory_name=r.get('subcategory_name'),
            classification_id=r.get('classification_id'),
            classification_name=r.get('classification_name'),
            attributes=[],
            cannabinoids=[],
            concentrate_types=[],
        )
        for r in rows
    ]

    # Enrich with nested attribute / cannabinoid / concentrate arrays.
    # Plan 29-14 v4 perf: run the 3 enrichment queries in parallel on
    # separate pool connections so latency = max() rather than sum of 3
    # sequential round-trips.
    # D-25: product_attribute_joins.source NEVER exposed.
    if data:
        ids = [r['id'] for r in rows]

        async def _attr_rows():
            async with pool.acquire() as c:
                return await c.fetch(
                    '''
                    SELECT paj.product_id, a.name, ac.name AS category
                    FROM product_attribute_joins paj
                    JOIN attributes a ON a.id = paj.attribute_id
                    JOIN attribute_categories ac ON ac.id = a.attribute_category_id
                    WHERE paj.product_id = ANY($1::text[])
                    ''',
                    ids,
                )

        async def _cann_rows():
            async with pool.acquire() as c:
                return await c.fetch(
                    '''
                    SELECT pcj.product_id, c.name
                    FROM product_cannabinoid_joins pcj
                    JOIN cannabinoids c ON c.id = pcj.cannabinoid_id
                    WHERE pcj.product_id = ANY($1::text[])
                    ''',
                    ids,
                )

        async def _conc_rows():
            async with pool.acquire() as c:
                return await c.fetch(
                    '''
                    SELECT pctj.product_id, ct.name
                    FROM product_concentrate_type_joins pctj
                    JOIN concentrate_types ct ON ct.id = pctj.concentrate_type_id
                    WHERE pctj.product_id = ANY($1::text[])
                    ''',
                    ids,
                )

        # Phase 2.1 H-1: return_exceptions=True so a single bad enrichment
        # query degrades to empty arrays (the documented FLAT-shape default
        # at lines 227-229) instead of nuking the whole catalog page with
        # a 500. asyncpg pool max_size=10 — sustained 500s would otherwise
        # exhaust the pool one connection per error.
        enrich_results = await asyncio.gather(
            _attr_rows(), _cann_rows(), _conc_rows(),
            return_exceptions=True,
        )
        for _err in enrich_results:
            if isinstance(_err, BaseException):
                log.warning(
                    'list_products: enrichment query failed, '
                    'degrading to empty: %s', _err,
                )
        attr_rows, cann_rows, conc_rows = (
            [] if isinstance(x, BaseException) else x for x in enrich_results
        )

        from api.schemas import AttributeOut

        attrs_by_pid: dict[str, list[AttributeOut]] = {}
        for r in attr_rows:
            attrs_by_pid.setdefault(r['product_id'], []).append(
                AttributeOut(name=r['name'], category=r['category'])
            )
        cann_by_pid: dict[str, list[str]] = {}
        for r in cann_rows:
            cann_by_pid.setdefault(r['product_id'], []).append(r['name'])
        conc_by_pid: dict[str, list[str]] = {}
        for r in conc_rows:
            conc_by_pid.setdefault(r['product_id'], []).append(r['name'])

        for item in data:
            item.attributes = attrs_by_pid.get(item.id, [])
            item.cannabinoids = cann_by_pid.get(item.id, [])
            item.concentrate_types = conc_by_pid.get(item.id, [])

    next_cursor = None
    if not use_offset and has_more and data:
        last = rows[-1]
        next_cursor = encode_cursor({'name': last['name'], 'id': last['id']})

    return PaginatedProducts(
        data=data,
        next_cursor=next_cursor,
        has_more=has_more,
        total=total,
    )


@router.get('/api/products/{product_id}', response_model=ProductDetailOut)
async def get_product_detail(
    product_id: str,
    pool=Depends(get_pool),
) -> ProductDetailOut:
    """Plan 29-13: single-product payload for the detail drawer on
    /curated-catalog. Extends the flat list shape with strain-level
    enrichment (description, breeder, terpene names).
    """
    import asyncio

    sql = '''
        SELECT p.id, p.name, p.description, p.image_url, p.amount, p.uom,
               p.brand_id, b.name AS brand_name,
               p.strain_id, s.name AS strain_name,
               s.description AS strain_description,
               br.name AS breeder_name,
               p.category_id, c.name AS category_name,
               p.subcategory_id, sc.name AS subcategory_name,
               p.classification_id, cls.name AS classification_name
        FROM products p
        LEFT JOIN brands b ON p.brand_id = b.id
        LEFT JOIN strains s ON p.strain_id = s.id
        LEFT JOIN breeders br ON s.breeder_id = br.id
        LEFT JOIN categories c ON p.category_id = c.id
        LEFT JOIN subcategories sc ON p.subcategory_id = sc.id
        LEFT JOIN classifications cls ON p.classification_id = cls.id
        WHERE p.id = $1
    '''

    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, product_id)

    if not rows:
        raise HTTPException(status_code=404, detail='Product not found')

    r = rows[0]

    # Parallel enrichment: attributes + cannabinoids + concentrate types on
    # the product; terpenes on the strain (if any).
    async def _attr_rows():
        async with pool.acquire() as c:
            return await c.fetch(
                '''
                SELECT a.name, ac.name AS category
                FROM product_attribute_joins paj
                JOIN attributes a ON a.id = paj.attribute_id
                JOIN attribute_categories ac ON ac.id = a.attribute_category_id
                WHERE paj.product_id = $1
                ''',
                product_id,
            )

    async def _cann_rows():
        async with pool.acquire() as c:
            return await c.fetch(
                '''
                SELECT c.name
                FROM product_cannabinoid_joins pcj
                JOIN cannabinoids c ON c.id = pcj.cannabinoid_id
                WHERE pcj.product_id = $1
                ''',
                product_id,
            )

    async def _conc_rows():
        async with pool.acquire() as c:
            return await c.fetch(
                '''
                SELECT ct.name
                FROM product_concentrate_type_joins pctj
                JOIN concentrate_types ct ON ct.id = pctj.concentrate_type_id
                WHERE pctj.product_id = $1
                ''',
                product_id,
            )

    async def _terp_rows():
        strain_id = r.get('strain_id')
        if not strain_id:
            return []
        async with pool.acquire() as c:
            return await c.fetch(
                '''
                SELECT t.name
                FROM strain_terpene_joins stj
                JOIN terpenes t ON t.id = stj.terpene_id
                WHERE stj.strain_id = $1
                ''',
                strain_id,
            )

    # Phase 2.1 H-1: return_exceptions=True so a single bad enrichment
    # query degrades to an empty array on the detail drawer instead of
    # 500'ing the entire product page. attributes/cannabinoids/concentrate
    # types/terpenes all default to [] in the schema.
    enrich_results = await asyncio.gather(
        _attr_rows(), _cann_rows(), _conc_rows(), _terp_rows(),
        return_exceptions=True,
    )
    for _err in enrich_results:
        if isinstance(_err, BaseException):
            log.warning(
                'get_product_detail(%s): enrichment query failed, '
                'degrading to empty: %s', product_id, _err,
            )
    attr_rows, cann_rows, conc_rows, terp_rows = (
        [] if isinstance(x, BaseException) else x for x in enrich_results
    )

    from api.schemas import AttributeOut

    return ProductDetailOut(
        id=r['id'],
        name=r['name'],
        description=r.get('description'),
        image_url=r.get('image_url'),
        amount=r.get('amount'),
        uom=r.get('uom'),
        brand_id=r.get('brand_id'),
        brand_name=r.get('brand_name'),
        strain_id=r.get('strain_id'),
        strain_name=r.get('strain_name'),
        strain_description=r.get('strain_description'),
        breeder_name=r.get('breeder_name'),
        category_id=r.get('category_id'),
        category_name=r.get('category_name'),
        subcategory_id=r.get('subcategory_id'),
        subcategory_name=r.get('subcategory_name'),
        classification_id=r.get('classification_id'),
        classification_name=r.get('classification_name'),
        attributes=[
            AttributeOut(name=a['name'], category=a['category'])
            for a in attr_rows
        ],
        cannabinoids=[c['name'] for c in cann_rows],
        concentrate_types=[c['name'] for c in conc_rows],
        terpenes=[t['name'] for t in terp_rows],
    )
