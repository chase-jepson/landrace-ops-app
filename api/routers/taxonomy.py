"""Small-table list endpoints — categories, subcategories, classifications,
terpenes, attributes, cannabinoids, concentrate_types, states.

All responses: ``{"data": [ {...row...}, ... ]}``. No cursor — these tables
are O(10)-O(200) rows.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends

from api.db import get_pool

router = APIRouter()


def _row_to_dict(r) -> dict:
    return dict(r)


async def _simple_list(pool, sql: str) -> dict:
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql)
    return {'data': [_row_to_dict(r) for r in rows]}


@router.get('/api/categories')
async def list_categories(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        'SELECT id, name, default_uom FROM categories ORDER BY name',
    )


@router.get('/api/subcategories')
async def list_subcategories(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        '''
        SELECT sc.id, sc.name, sc.category_id, c.name AS category_name
        FROM subcategories sc
        JOIN categories c ON c.id = sc.category_id
        ORDER BY c.name, sc.name
        ''',
    )


@router.get('/api/classifications')
async def list_classifications(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        'SELECT id, name FROM classifications ORDER BY name',
    )


@router.get('/api/terpenes')
async def list_terpenes(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        'SELECT id, name FROM terpenes ORDER BY name',
    )


@router.get('/api/attributes')
async def list_attributes(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        '''
        SELECT a.id, a.name, a.attribute_category_id,
               ac.name AS attribute_category_name
        FROM attributes a
        JOIN attribute_categories ac ON ac.id = a.attribute_category_id
        ORDER BY ac.name, a.name
        ''',
    )


@router.get('/api/cannabinoids')
async def list_cannabinoids(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        'SELECT id, name FROM cannabinoids ORDER BY name',
    )


@router.get('/api/concentrate_types')
async def list_concentrate_types(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        'SELECT id, name FROM concentrate_types ORDER BY name',
    )


@router.get('/api/states')
async def list_states(pool=Depends(get_pool)):
    return await _simple_list(
        pool,
        '''
        SELECT abbreviation, name, legal_status, tracking_system,
               regulatory_agency
        FROM states
        ORDER BY abbreviation
        ''',
    )
