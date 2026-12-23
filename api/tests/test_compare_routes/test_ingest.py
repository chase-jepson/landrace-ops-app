"""Tests for POST /api/compare/ingest/dispensary."""
from __future__ import annotations

import json
from pathlib import Path

from api.tests.test_compare_routes._helpers import auth_headers

EXAMPLE_MENUS = Path(__file__).resolve().parents[3] / 'examples' / 'menus'


def _ingest(client, dispensary_id: str = 'd-1'):
    return client.post(
        '/api/compare/ingest/dispensary',
        json={'dispensary_id': dispensary_id},
        headers=auth_headers(),
    )


def test_ingest_dispensary_reads_the_menu_file(client, db_pool, monkeypatch):
    monkeypatch.setenv('LOCAL_MENU_DIR', str(EXAMPLE_MENUS))
    # FakePool.fetchrow returns fetch_rows[0] — stage the dispensary row.
    db_pool.conn.fetch_rows = [{'id': 'd-1', 'menu_url': 'local://example-home.csv'}]
    resp = _ingest(client)
    assert resp.status_code == 200, resp.text
    assert resp.json()['product_count'] == 70
    # The stored menu belongs to the signed-in user, not to the file.
    sql, args = next(e for e in db_pool.conn.sql_log if 'INSERT INTO csv_parses' in e[0])
    menu = next(json.loads(a) for a in args if isinstance(a, str) and '"products"' in a)
    assert menu['dispensary_id'].startswith('home:')
    assert len(menu['products']) == 70


def test_ingest_dispensary_says_which_columns_to_fix(client, db_pool, monkeypatch, tmp_path):
    (tmp_path / 'my-store.csv').write_text('Name,Price\nA,10\n')
    monkeypatch.setenv('LOCAL_MENU_DIR', str(tmp_path))
    db_pool.conn.fetch_rows = [{'id': 'd-1', 'menu_url': 'local://my-store.csv'}]
    resp = _ingest(client)
    assert resp.status_code == 422
    detail = resp.json()['detail']
    assert detail['code'] == 'ingest_failed'
    assert 'category (no column fits)' in detail['message']


def test_ingest_dispensary_not_found(client, db_pool):
    db_pool.conn.fetch_rows = []
    resp = _ingest(client, 'd-missing')
    assert resp.status_code == 404
    assert resp.json()['detail']['code'] == 'dispensary_not_found'


def test_ingest_dispensary_no_menu_url(client, db_pool):
    db_pool.conn.fetch_rows = [{'id': 'd-1', 'menu_url': None}]
    resp = _ingest(client)
    assert resp.status_code == 422
    assert resp.json()['detail']['code'] == 'no_menu_url'


def test_ingest_dispensary_requires_auth(client):
    resp = client.post('/api/compare/ingest/dispensary', json={'dispensary_id': 'd-1'})
    assert resp.status_code == 401
