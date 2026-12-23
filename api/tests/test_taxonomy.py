"""Taxonomy endpoints — categories, subcategories, classifications, terpenes,
attributes, cannabinoids, concentrate_types, states.

All return ``{"data": [...]}``. No cursor, no filters — these tables are tiny
and fully loaded on every request.
"""
import pytest


@pytest.mark.parametrize(
    'path,rows',
    [
        ('/api/categories', [{'id': 'c1', 'name': 'Flower', 'default_uom': 'g'}]),
        (
            '/api/subcategories',
            [{'id': 'sc1', 'name': 'Buds', 'category_id': 'c1', 'category_name': 'Flower'}],
        ),
        ('/api/classifications', [{'id': 'cl1', 'name': 'Indica'}]),
        ('/api/terpenes', [{'id': 't1', 'name': 'Myrcene'}]),
        (
            '/api/attributes',
            [
                {
                    'id': 'a1',
                    'name': 'Sleepy',
                    'attribute_category_id': 'ac1',
                    'attribute_category_name': 'Effect',
                }
            ],
        ),
        ('/api/cannabinoids', [{'id': 'cn1', 'name': 'THC'}]),
        ('/api/concentrate_types', [{'id': 'ct1', 'name': 'Live Resin'}]),
        (
            '/api/states',
            [
                {
                    'abbreviation': 'CA',
                    'name': 'California',
                    'legal_status': 'recreational',
                    'tracking_system': 'metrc',
                    'regulatory_agency': 'DCC',
                }
            ],
        ),
    ],
)
def test_taxonomy_endpoint_returns_data_envelope(client, db_pool, path, rows):
    db_pool.conn.fetch_rows = rows
    r = client.get(path)
    assert r.status_code == 200, f'{path}: {r.text}'
    body = r.json()
    assert 'data' in body
    assert len(body['data']) == 1
