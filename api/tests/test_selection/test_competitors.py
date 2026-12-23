"""Tests for api.services.selection.competitors — 20-nearest-in-20mi SQL (COMP-03).

RESEARCH Pattern 4 verbatim: earthdistance + earth_box bounding box + MSO
collapse via ROW_NUMBER OVER PARTITION BY COALESCE(parent_brand_id, id).

Uses the FakePool fixture from conftest.py — zero live DB.
"""
from __future__ import annotations

import pytest

from api.services.selection.competitors import CompetitorRow, select_nearest


def _row(id_: str, miles: float, *, parent_brand_id: str | None = None,
         menu_url: str | None = None,
         lat: float = 34.05, lng: float = -118.25, name: str = 'Test Dispo',
         chain_size: int = 1):
    return {
        'id': id_,
        'name': name,
        'menu_url': menu_url,
        'latitude': lat,
        'longitude': lng,
        'miles': miles,
        'parent_brand_id': parent_brand_id,
        'chain_size': chain_size,
    }


@pytest.mark.asyncio
async def test_select_nearest_returns_competitor_rows(fake_pool):
    fake_pool.conn.fetch_rows = [
        _row('d1', 1.2, parent_brand_id='b1', name='Example Leaf North'),
        _row('d2', 4.5, parent_brand_id=None, name='Corner Shop'),
        _row('d3', 9.9, parent_brand_id='b2', name='Example Chain'),
    ]
    rows = await select_nearest(fake_pool, 'home-1')
    assert len(rows) == 3
    assert all(isinstance(r, CompetitorRow) for r in rows)
    assert rows[0].id == 'd1'
    assert rows[0].name == 'Example Leaf North'
    assert rows[0].miles == pytest.approx(1.2)
    assert rows[0].parent_brand_id == 'b1'
    assert rows[1].parent_brand_id is None
    assert rows[2].id == 'd3'


@pytest.mark.asyncio
async def test_select_nearest_sql_signature(fake_pool):
    fake_pool.conn.fetch_rows = []
    await select_nearest(fake_pool, 'home-1')
    sql = fake_pool.conn.last_sql or ''
    # 32-uat: no distance cap. `earth_box` and `<= 20` removed along with
    # MIN_COHORT_FOR_PAID — we always return the N closest.
    assert 'll_to_earth' in sql
    assert 'earth_distance' in sql
    assert '1609.344' in sql  # meters → miles divisor
    assert 'ROW_NUMBER() OVER' in sql
    assert 'PARTITION BY COALESCE(parent_brand_id, id)' in sql
    assert 'LIMIT $2' in sql
    # Issue #315: chain_size CTE drives the leaderboard's affiliation
    # badge. Verifies the SQL projects the count, not just the parent
    # brand id.
    assert 'chain_size' in sql
    assert 'dispensary_count' in sql
    # Issue #42: projection includes the menu URL column.
    assert 'd.menu_url' in sql
    assert 'r.menu_url' in sql
    # Explicit assertions that the retired pieces are gone (defensive):
    assert 'earth_box' not in sql
    assert 'miles <= 20' not in sql


@pytest.mark.asyncio
async def test_select_nearest_returns_menu_url(fake_pool):
    """Issue #42: menu_url flows through
    from the row dict into the CompetitorRow dataclass."""
    fake_pool.conn.fetch_rows = [
        _row(
            'd1', 1.0,
            menu_url='local://foo.csv',
        ),
        _row(
            'd2', 2.0,
            menu_url='local://bar.csv',
        ),
        _row('d3', 3.0),  # both null
    ]
    rows = await select_nearest(fake_pool, 'home-1')
    assert rows[0].menu_url == 'local://foo.csv'
    assert rows[1].menu_url == 'local://bar.csv'
    assert rows[2].menu_url is None


@pytest.mark.asyncio
async def test_select_nearest_returns_chain_size(fake_pool):
    """Issue #315: chain_size from the chain_size CTE plumbs through to
    CompetitorRow so the executor can classify chain_affiliation."""
    fake_pool.conn.fetch_rows = [
        _row('d1', 1.0, parent_brand_id=None, chain_size=1),
        _row('d2', 2.0, parent_brand_id='b-example leaf', chain_size=40),
        _row('d3', 3.0, parent_brand_id='b-chain', chain_size=120),
    ]
    rows = await select_nearest(fake_pool, 'home-1')
    assert rows[0].chain_size == 1
    assert rows[1].chain_size == 40
    assert rows[2].chain_size == 120


@pytest.mark.asyncio
async def test_select_nearest_chain_size_defaults_to_one(fake_pool):
    """Defensive: when the SQL returns NULL chain_size (legacy DB without
    the CTE), the dataclass still constructs with chain_size=1."""
    fake_pool.conn.fetch_rows = [
        _row('d1', 1.0, parent_brand_id=None, chain_size=None),  # type: ignore[arg-type]
    ]
    rows = await select_nearest(fake_pool, 'home-1')
    assert rows[0].chain_size == 1


@pytest.mark.asyncio
async def test_select_nearest_args_forwarded(fake_pool):
    fake_pool.conn.fetch_rows = []
    await select_nearest(fake_pool, 'home-42', limit=15)
    args = fake_pool.conn.last_args
    assert args[0] == 'home-42'
    assert args[1] == 15


@pytest.mark.asyncio
async def test_select_nearest_default_limit_10(fake_pool):
    """32-uat: default limit dropped from 20 → 10."""
    fake_pool.conn.fetch_rows = []
    await select_nearest(fake_pool, 'home-1')
    assert fake_pool.conn.last_args[1] == 10


@pytest.mark.asyncio
async def test_select_nearest_returns_fewer_without_error(fake_pool):
    """Fewer rows in the table is fine — no quality gate in selection."""
    fake_pool.conn.fetch_rows = [
        _row(f'd{i}', float(i), name=f'Dispo {i}') for i in range(1, 8)
    ]
    rows = await select_nearest(fake_pool, 'home-1')
    assert len(rows) == 7  # no filtering, no error
