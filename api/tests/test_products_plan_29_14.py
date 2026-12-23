"""Plan 29-14: sort_by enum, strain filter, offset pagination.

Uses the FakePool/FakeConnection pattern from conftest.py — we assert on the
shape of the SQL emitted, not against a live DB.
"""


def _fake_row(pid: str, name: str) -> dict:
    return {
        'id': pid,
        'name': name,
        'description': None,
        'image_url': None,
        'amount': None,
        'uom': None,
        'brand_id': 'b1',
        'brand_name': 'Acme',
        'strain_id': None,
        'strain_name': None,
        'category_id': 'c1',
        'category_name': 'Flower',
        'subcategory_id': None,
        'subcategory_name': None,
        'classification_id': None,
        'classification_name': None,
    }


# --- sort_by ----------------------------------------------------------------


def test_sort_default_uses_denormalized_sort_columns(client, db_pool):
    # Plan 29-14 Option D: default sort uses the sort_*_lower columns on
    # products so the composite index idx_products_default_sort drives an
    # index-only scan.
    db_pool.conn.fetch_rows = [_fake_row('p1', 'Zeta')]
    r = client.get('/api/products?limit=5')
    assert r.status_code == 200, r.text
    sql = db_pool.conn.last_sql or ''
    assert 'p.sort_category_lower NULLS LAST' in sql
    assert 'p.sort_brand_lower NULLS LAST' in sql
    assert 'p.sort_name_lower' in sql


def test_sort_by_name_preset(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_row('p1', 'A')]
    r = client.get('/api/products?sort_by=name&limit=5')
    assert r.status_code == 200, r.text
    sql = db_pool.conn.last_sql or ''
    assert 'ORDER BY p.sort_name_lower' in sql
    assert 'sort_category_lower' not in sql.replace('ORDER BY p.sort_name_lower', '')


def test_sort_by_invalid_rejects(client, db_pool):
    r = client.get('/api/products?sort_by=random_column&limit=5')
    assert r.status_code == 422


# --- strain filter ----------------------------------------------------------


def test_strain_filter_adds_where_clause(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_row('p1', 'Prod')]
    r = client.get('/api/products?strain=Blue%20Dream&limit=5')
    assert r.status_code == 200, r.text
    sql = db_pool.conn.last_sql or ''
    # Plan 29-14: strain filter is multi-value ANY($N)
    assert 's.name = ANY(' in sql
    assert ['Blue Dream'] in db_pool.conn.last_args


def test_multi_brand_filter(client, db_pool):
    db_pool.conn.fetch_rows = []
    r = client.get('/api/products?brand=Acme&brand=Zeta&limit=5')
    assert r.status_code == 200, r.text
    sql = db_pool.conn.last_sql or ''
    assert 'b.name = ANY(' in sql
    assert ['Acme', 'Zeta'] in db_pool.conn.last_args


# --- offset pagination ------------------------------------------------------


def test_offset_path_populates_total(client, db_pool):
    # Plan 29-14: COUNT(*) always runs (paired with FK indexes for speed).
    # "always need a page count, that's standard."
    db_pool.conn.fetch_rows = [_fake_row(f'p{i}', f'P{i}') for i in range(5)]
    db_pool.conn.fetchval_value = 127
    r = client.get('/api/products?offset=50&limit=25')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['total'] == 127
    assert body['next_cursor'] is None
    assert body['has_more'] is True


def test_offset_path_last_page_has_more_false(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_row('p1', 'P1')]
    db_pool.conn.fetchval_value = 101
    r = client.get('/api/products?offset=100&limit=25')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['total'] == 101
    assert body['has_more'] is False


def test_offset_path_filtered_uses_count_star(client, db_pool):
    # With filters, we run COUNT(*) alongside the SELECT for an exact total.
    db_pool.conn.fetch_rows = [_fake_row('p1', 'P1')]
    db_pool.conn.fetchval_value = 42
    r = client.get('/api/products?category=Flower&offset=25&limit=25')
    assert r.status_code == 200, r.text
    select_entries = [
        entry for entry in db_pool.conn.sql_log
        if 'LIMIT 25 OFFSET 25' in entry[0]
    ]
    assert len(select_entries) == 1
    assert any('COUNT(*)' in entry[0] for entry in db_pool.conn.sql_log) or \
        'COUNT(*)' in (db_pool.conn.last_sql or '')


def test_offset_path_unfiltered_uses_reltuples(client, db_pool):
    # Plan 29-14 perf: unfiltered COUNT(*) is ~7s on a large products
    # table. Swap for an instant pg_class.reltuples read when there are no
    # WHERE clauses.
    db_pool.conn.fetch_rows = [_fake_row('p1', 'P1')]
    db_pool.conn.fetchval_value = 100000
    r = client.get('/api/products?offset=0&limit=25')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['total'] == 100000
    # COUNT(*) must NOT be emitted for the unfiltered path
    assert not any('COUNT(*)' in entry[0] for entry in db_pool.conn.sql_log)
    assert any(
        'reltuples' in entry[0] for entry in db_pool.conn.sql_log
    ) or 'reltuples' in (db_pool.conn.last_sql or '')


def test_cursor_path_unchanged_total_none(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_row(f'p{i}', f'P{i}') for i in range(3)]
    r = client.get('/api/products?limit=3')
    assert r.status_code == 200, r.text
    body = r.json()
    # Back-compat: cursor path still returns total=None
    assert body['total'] is None
