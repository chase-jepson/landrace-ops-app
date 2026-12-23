"""Plan 29-13: /api/dispensaries gains offset-based pagination + total
so the /market-scan table pager can render the correct page range.
"""


ROW = {
    'id': 'd-1', 'name': 'Acme Dispensary',
    'type': 'dispensary', 'license_type': 'recreational',
    'address': '1 Main St', 'city': 'Denver', 'state': 'CO',
    'zip_code': '80202', 'phone': None, 'website': None,
    'latitude': 39.7, 'longitude': -104.9,
    'services': None,
}


def test_offset_mode_returns_total(client, db_pool):
    """When offset is provided, response includes a non-null total."""
    db_pool.conn.fetch_rows = [ROW]
    db_pool.conn.fetchval_value = 42

    response = client.get('/api/dispensaries?offset=0&limit=10')

    assert response.status_code == 200
    body = response.json()
    assert body['total'] == 42
    assert len(body['data']) == 1
    # cursor mode is skipped in offset mode
    assert body['next_cursor'] is None


def test_cursor_mode_returns_total_none(client, db_pool):
    """Existing cursor-based callers (map bulk fetch path) see total=None."""
    db_pool.conn.fetch_rows = [ROW]

    response = client.get('/api/dispensaries?limit=10')

    assert response.status_code == 200
    body = response.json()
    assert body['total'] is None


def test_offset_mode_with_filters_totals_match(client, db_pool):
    """Filtered offset queries return the filtered count via the COUNT path."""
    db_pool.conn.fetch_rows = [ROW]
    db_pool.conn.fetchval_value = 7

    response = client.get('/api/dispensaries?type=dispensary&offset=0&limit=23')

    assert response.status_code == 200
    body = response.json()
    assert body['total'] == 7
