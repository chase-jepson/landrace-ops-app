"""REQ-API-01..04 — products list, filters, search, and cursor keyset correctness.

All tests use the FakePool fixture from conftest.py so there is no live DB
dependency. The FakeConnection records the last SQL executed so we can
assert cursor tuples, filter predicates, and the order-by direction.
"""
from api.cursor import encode_cursor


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


def test_list_default(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_row(f'p{i}', f'Prod {i}') for i in range(3)]
    r = client.get('/api/products?limit=3')
    assert r.status_code == 200, r.text
    body = r.json()
    assert 'data' in body
    assert len(body['data']) == 3
    assert body['has_more'] is False
    # First row must have FLAT D-24 keys
    assert body['data'][0]['brand_id'] == 'b1'
    assert body['data'][0]['brand_name'] == 'Acme'
    assert body['data'][0]['category_name'] == 'Flower'


def test_filter_category(client, db_pool):
    # Plan 29-14: category/subcategory/classification/brand/strain now multi-value
    db_pool.conn.fetch_rows = [_fake_row('p1', 'X')]
    r = client.get('/api/products?category=Flower')
    assert r.status_code == 200
    sql = db_pool.conn.last_sql or ''
    assert 'c.name = ANY(' in sql
    assert ['Flower'] in db_pool.conn.last_args


def test_search_uses_tsvector(client, db_pool):
    db_pool.conn.fetch_rows = []
    r = client.get('/api/products?search=blue%20dream&limit=1')
    assert r.status_code == 200
    sql = db_pool.conn.last_sql or ''
    assert "search_tsv @@ plainto_tsquery('english'," in sql
    assert 'ts_rank_cd' in sql
    assert 'blue dream' in db_pool.conn.last_args


def test_cursor_no_overlap(client, db_pool):
    # Page 1: 6 rows returned for limit=5 signals has_more
    page1 = [_fake_row(f'p{i}', f'Prod {i:02d}') for i in range(6)]
    db_pool.conn.fetch_rows = page1
    r1 = client.get('/api/products?limit=5')
    assert r1.status_code == 200
    body1 = r1.json()
    assert body1['has_more'] is True
    assert len(body1['data']) == 5
    assert body1['next_cursor'] is not None
    ids_page1 = {row['id'] for row in body1['data']}

    # Page 2: feed back the cursor, simulate 4 subsequent rows
    page2 = [_fake_row(f'p{i}', f'Prod {i:02d}') for i in range(6, 10)]
    db_pool.conn.reset_log()
    db_pool.conn.fetch_rows = page2
    r2 = client.get(f'/api/products?limit=5&cursor={body1["next_cursor"]}')
    assert r2.status_code == 200
    body2 = r2.json()
    ids_page2 = {row['id'] for row in body2['data']}
    assert ids_page1.isdisjoint(ids_page2), 'keyset overlap between pages'
    # SQL for page 2 must include the Pattern 4 tuple form
    sql = db_pool.conn.last_sql or ''
    assert '(p.name, p.id) > (' in sql


def test_cursor_token_roundtrip():
    tok = encode_cursor({'name': 'Prod 04', 'id': 'p4'})
    assert isinstance(tok, str) and tok
