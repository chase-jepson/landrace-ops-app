"""Tests for GET /api/compare/home-search.

Uses FakePool from conftest. No live DB.
"""
from __future__ import annotations

from api.tests.test_compare_routes._helpers import auth_headers  # noqa: F401 — sets env


def test_home_search_happy(client, db_pool):
    db_pool.conn.fetch_rows = [
        {'id': 'disp_1', 'name': 'Sampleton Cannabis',   'city': 'Springfield', 'state': 'MA', 'latitude': 30.0, 'longitude': -140.0},
        {'id': 'disp_2', 'name': 'Sampleton Wellness',  'city': 'Riverton', 'state': 'CA', 'latitude': 31.0, 'longitude': -141.0},
        {'id': 'disp_3', 'name': 'High Sampleton',      'city': 'Lakeside', 'state': 'CO', 'latitude': 32.0, 'longitude': -142.0},
    ]
    resp = client.get('/api/compare/home-search', params={'q': 'Sampleton'})
    assert resp.status_code == 200
    body = resp.json()
    assert 'results' in body
    assert len(body['results']) == 3
    first = body['results'][0]
    # Shape matches HomeSearchResult
    for k in ('id', 'name', 'city', 'state', 'latitude', 'longitude'):
        assert k in first


def test_home_search_empty_query(client, db_pool):
    # Empty query short-circuits at the service layer — no DB round-trip needed.
    db_pool.conn.fetch_rows = []
    resp = client.get('/api/compare/home-search', params={'q': ''})
    assert resp.status_code == 200
    assert resp.json() == {'results': []}


def test_home_search_route_is_importable():
    # Route registration smoke test — confirms the router module loads.
    from api.routers import compare as compare_mod
    paths = [r.path for r in compare_mod.router.routes]
    assert '/api/compare/home-search' in paths
