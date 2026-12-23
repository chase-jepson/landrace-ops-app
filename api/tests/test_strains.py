"""Strains list endpoint shape tests."""


def _fake_strain(sid: str, name: str) -> dict:
    return {
        'id': sid,
        'name': name,
        'description': None,
        'classification_name': 'Indica',
        'breeder_name': None,
    }


def test_strains_list_default(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_strain('s1', 'Blue Dream')]
    r = client.get('/api/strains?limit=1')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['data'][0]['id'] == 's1'
    assert body['data'][0]['classification_name'] == 'Indica'
    # Nested lists default to [] — second-query join returned nothing
    assert body['data'][0]['terpenes'] == []
    assert body['data'][0]['attributes'] == []


def test_strains_filter_classification(client, db_pool):
    db_pool.conn.fetch_rows = []
    r = client.get('/api/strains?classification=Sativa')
    assert r.status_code == 200
    sql = db_pool.conn.last_sql or ''
    assert 'cls.name =' in sql
    assert 'Sativa' in db_pool.conn.last_args
