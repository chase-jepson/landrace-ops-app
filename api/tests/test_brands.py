"""Brands list endpoint shape tests."""


def _fake_brand(bid: str, name: str) -> dict:
    return {
        'id': bid,
        'name': name,
        'description': None,
        'website': None,
        'is_mso': False,
        'parent_brand_id': None,
        'parent_name': None,
        'logo_url': None,
    }


def test_brands_list_default(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_brand('b1', 'Example Banner')]
    r = client.get('/api/brands?limit=1')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['data'][0]['id'] == 'b1'
    assert body['data'][0]['name'] == 'Example Banner'
    assert body['has_more'] is False


def test_brands_search_uses_ilike_typeahead(client, db_pool):
    # Plan 29-14: switched brand search from plainto_tsquery to ILIKE so
    # short prefix queries ("co") match during combobox typing.
    db_pool.conn.fetch_rows = []
    r = client.get('/api/brands?search=banner')
    assert r.status_code == 200
    sql = db_pool.conn.last_sql or ''
    assert 'b.name ILIKE' in sql
    assert '%banner%' in db_pool.conn.last_args


def test_brands_top_endpoint(client, db_pool):
    db_pool.conn.fetch_rows = [
        {**_fake_brand(f'b{i}', f'Brand {i}'), 'product_count': 100 - i}
        for i in range(3)
    ]
    r = client.get('/api/brands/top?limit=50')
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body['data']) == 3
    assert body['next_cursor'] is None
    assert body['has_more'] is False
    # Plan 29-14 v4 perf: CTE-first pattern (count then join) so the
    # aggregation runs as an index-only scan on products.brand_id.
    sql = db_pool.conn.last_sql or ''
    assert 'WITH brand_counts AS' in sql
    assert 'JOIN brands b ON b.id = bc.brand_id' in sql
    assert 'ORDER BY product_count DESC' in sql
