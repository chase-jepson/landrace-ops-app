"""GET /api/products/{id} — detail endpoint.

Plan 29-13: product detail drawer on /curated-catalog needs a by-id route
that returns strain-enriched payload (description, breeder, terpenes).
"""


PRODUCT_ROW = {
    'id': 'p-1',
    'name': 'Blue Dream 1g',
    'description': 'A balanced hybrid pre-roll.',
    'image_url': 'https://r2.landraceops.com/p-1.jpg',
    'amount': '1',
    'uom': 'g',
    'brand_id': 'b-1',
    'brand_name': 'Acme',
    'strain_id': 's-1',
    'strain_name': 'Blue Dream',
    'category_id': 'c-1',
    'category_name': 'Flower',
    'subcategory_id': 'sc-1',
    'subcategory_name': 'Pre-Roll',
    'classification_id': 'cls-1',
    'classification_name': 'Hybrid',
    'strain_description': 'Sativa-leaning hybrid with berry notes.',
    'breeder_name': 'Sample Breeder',
}


def test_product_detail_200_returns_enriched_payload(client, db_pool):
    db_pool.conn.fetch_rows = [PRODUCT_ROW]
    # The fake conftest returns the same join_rows for every enrichment
    # query, so keep it empty here — specific enrichment tests belong in
    # the list-endpoint test file where the fake's behavior is set up.
    db_pool.conn.join_rows = []

    response = client.get('/api/products/p-1')

    assert response.status_code == 200
    body = response.json()

    assert body['id'] == 'p-1'
    assert body['name'] == 'Blue Dream 1g'
    assert body['description'] == 'A balanced hybrid pre-roll.'
    assert body['strain_description'] == 'Sativa-leaning hybrid with berry notes.'
    assert body['breeder_name'] == 'Sample Breeder'
    # D-24 flat keys preserved
    assert body['brand_id'] == 'b-1'
    assert body['brand_name'] == 'Acme'
    assert body['classification_name'] == 'Hybrid'
    # New detail-specific arrays are present (default empty when no
    # enrichment rows are provided).
    assert body['terpenes'] == []
    assert body['cannabinoids'] == []


def test_product_detail_404_on_unknown_id(client, db_pool):
    db_pool.conn.fetch_rows = []

    response = client.get('/api/products/does-not-exist')

    assert response.status_code == 404
    assert response.json()['detail']


def test_product_detail_omits_terpenes_when_strain_missing(client, db_pool):
    row = {**PRODUCT_ROW, 'strain_id': None, 'strain_name': None,
           'strain_description': None, 'breeder_name': None}
    db_pool.conn.fetch_rows = [row]
    db_pool.conn.join_rows = []

    response = client.get('/api/products/p-1')

    assert response.status_code == 200
    body = response.json()
    assert body['strain_id'] is None
    assert body['strain_description'] is None
    assert body['breeder_name'] is None
    assert body['terpenes'] == []
