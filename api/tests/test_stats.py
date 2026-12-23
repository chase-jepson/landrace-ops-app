"""GET /api/stats/homepage — homepage hero counts."""
from __future__ import annotations


def test_homepage_stats_shape(client, db_pool):
    db_pool.conn.fetch_rows = [{
        'products': 1000,
        'brands': 2000,
        'dispensaries': 5000,
        'dispensary_states': 40,
    }]
    r = client.get('/api/stats/homepage')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {
        'products': 1000,
        'brands': 2000,
        'dispensaries': 5000,
        'dispensary_states': 40,
    }


def test_homepage_stats_zero_defaults(client, db_pool):
    """Empty DB shouldn't crash — all counts default to 0."""
    db_pool.conn.fetch_rows = [{
        'products': 0,
        'brands': 0,
        'dispensaries': 0,
        'dispensary_states': 0,
    }]
    r = client.get('/api/stats/homepage')
    assert r.status_code == 200, r.text
    assert r.json() == {
        'products': 0,
        'brands': 0,
        'dispensaries': 0,
        'dispensary_states': 0,
    }


def test_homepage_stats_query_includes_all_four_counts(client, db_pool):
    db_pool.conn.fetch_rows = [{
        'products': 1, 'brands': 1, 'dispensaries': 1, 'dispensary_states': 1,
    }]
    client.get('/api/stats/homepage')
    sql = (db_pool.conn.last_sql or '').lower()
    assert 'from products' in sql
    assert 'from brands' in sql
    assert 'from dispensaries' in sql
    assert 'count(distinct state)' in sql
