"""Tests for api.services.selection.home_search (COMP-01).

Uses the FakePool fixture from conftest.py — zero live DB.
"""
from __future__ import annotations

import pytest

from api.services.selection.home_search import HomeResult, search_home_dispensaries


@pytest.mark.asyncio
async def test_search_empty_query_returns_empty_list_no_db_hit(fake_pool):
    # Sanity — FakePool's fetch_rows is [] by default anyway.
    fake_pool.conn.fetch_rows = [
        {'id': 'X', 'name': 'Should not be seen', 'city': None,
         'state': None, 'latitude': None, 'longitude': None},
    ]
    rows = await search_home_dispensaries(fake_pool, '')
    assert rows == []
    # Never hit the DB.
    assert fake_pool.conn.last_sql is None

    rows = await search_home_dispensaries(fake_pool, '   ')
    assert rows == []
    assert fake_pool.conn.last_sql is None


@pytest.mark.asyncio
async def test_search_short_query_short_circuits(fake_pool):
    # api/01 M-4: 3-char minimum keeps the leading-wildcard substring
    # ILIKE from running an unindexed seq scan on every keystroke.
    fake_pool.conn.fetch_rows = [
        {'id': 'X', 'name': 'Should not be seen', 'city': None,
         'state': None, 'latitude': None, 'longitude': None},
    ]
    for short_query in ('a', 'ab', '  ab '):
        fake_pool.conn.last_sql = None
        rows = await search_home_dispensaries(fake_pool, short_query)
        assert rows == [], f'short query {short_query!r} should return []'
        assert fake_pool.conn.last_sql is None, (
            f'short query {short_query!r} hit the DB'
        )


@pytest.mark.asyncio
async def test_search_returns_home_result_dataclasses(fake_pool):
    fake_pool.conn.fetch_rows = [
        {'id': 'd1', 'name': 'Sampleton Cannabis', 'city': 'Springfield',
         'state': 'CA', 'latitude': 30.0, 'longitude': -140.0},
        {'id': 'd2', 'name': 'Sampleton Garden', 'city': 'Riverton',
         'state': 'CO', 'latitude': 31.0, 'longitude': -141.0},
        {'id': 'd3', 'name': 'Sampletonhead', 'city': None,
         'state': None, 'latitude': None, 'longitude': None},
    ]
    rows = await search_home_dispensaries(fake_pool, 'Sampleton')
    assert len(rows) == 3
    assert all(isinstance(r, HomeResult) for r in rows)
    assert rows[0].id == 'd1'
    assert rows[0].name == 'Sampleton Cannabis'
    assert rows[0].city == 'Springfield'
    assert rows[0].state == 'CA'
    assert rows[0].latitude == pytest.approx(30.0)
    assert rows[0].longitude == pytest.approx(-140.0)
    # Nullable fields pass through.
    assert rows[2].city is None
    assert rows[2].latitude is None


@pytest.mark.asyncio
async def test_search_uses_parameterized_sql(fake_pool):
    fake_pool.conn.fetch_rows = []
    await search_home_dispensaries(fake_pool, 'Sampleton')
    sql = fake_pool.conn.last_sql or ''
    # Parameterized — no f-string/percent interpolation of user input.
    assert 'ILIKE $1' in sql
    assert 'LIMIT $2' in sql
    # Query string flows as positional arg 1.
    assert fake_pool.conn.last_args[0] == 'Sampleton'
    # Default limit is 10.
    assert fake_pool.conn.last_args[1] == 10


@pytest.mark.asyncio
async def test_search_limit_overrideable(fake_pool):
    fake_pool.conn.fetch_rows = []
    await search_home_dispensaries(fake_pool, 'Sampleton', limit=5)
    assert fake_pool.conn.last_args[1] == 5


@pytest.mark.asyncio
async def test_search_trims_whitespace(fake_pool):
    fake_pool.conn.fetch_rows = []
    await search_home_dispensaries(fake_pool, '  Sampleton  ')
    # Whitespace should be trimmed before hitting SQL.
    assert fake_pool.conn.last_args[0] == 'Sampleton'


@pytest.mark.asyncio
async def test_search_filters_to_dispensaries_with_menu_url(fake_pool):
    # Dispensaries with no menu URL on file can't be ingested, so
    # the typeahead must filter them out. The filter lives in the SQL itself.
    fake_pool.conn.fetch_rows = []
    await search_home_dispensaries(fake_pool, 'Sampleton')
    sql = fake_pool.conn.last_sql or ''
    assert 'menu_url IS NOT NULL' in sql
