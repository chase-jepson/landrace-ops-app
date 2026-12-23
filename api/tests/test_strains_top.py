"""Plan 29-14: /api/strains/top returns top-N strains by product attachment count."""


def _fake_strain(sid: str, name: str) -> dict:
    return {
        'id': sid,
        'name': name,
        'description': None,
        'classification_name': 'Hybrid',
        'breeder_name': None,
        'product_count': 100,
    }


def test_strains_top_default_limit(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_strain(f's{i}', f'Strain {i}') for i in range(3)]
    r = client.get('/api/strains/top')
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body['data']) == 3
    assert body['data'][0]['name'] == 'Strain 0'
    # Top endpoint never paginates further
    assert body['next_cursor'] is None
    assert body['has_more'] is False


def test_strains_top_sql_counts_via_cte(client, db_pool):
    # Plan 29-14 v4 perf: CTE-first pattern — count per strain_id using the
    # products index, then join back to strains for metadata. Keeps the
    # aggregation fast on a large products table.
    db_pool.conn.fetch_rows = [_fake_strain('s1', 'Blue Dream')]
    r = client.get('/api/strains/top?limit=50')
    assert r.status_code == 200, r.text
    sql = db_pool.conn.last_sql or ''
    assert 'WITH strain_counts AS' in sql
    assert 'JOIN strains s ON s.id = sc.strain_id' in sql
    assert 50 in db_pool.conn.last_args


def test_strains_search_ilike_typeahead(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_strain('s1', 'Blue Dream')]
    r = client.get('/api/strains?search=blu&limit=10')
    assert r.status_code == 200, r.text
    sql = db_pool.conn.last_sql or ''
    # Typeahead uses ILIKE, not plainto_tsquery — short prefixes need to match
    assert 's.name ILIKE' in sql
    assert '%blu%' in db_pool.conn.last_args
