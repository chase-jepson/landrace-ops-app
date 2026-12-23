"""REQ-API-05 (state filter) + REQ-API-06 (CSV export) tests."""
import json

import pytest


@pytest.fixture(autouse=True)
def _clear_geojson_cache():
    """Phase 36 P5.4: process-local geojson cache persists across tests
    in the same process. Clear it so each test sees a fresh DB hit."""
    from api.routers.dispensaries import _geojson_cache
    _geojson_cache.clear()
    yield
    _geojson_cache.clear()


def _fake_disp(did: str, name: str, state: str = 'CA') -> dict:
    return {
        'id': did,
        'name': name,
        'type': 'dispensary',
        'license_type': 'adult-use',
        'address': '1 Main St',
        'city': 'Oakland',
        'state': state,
        'zip_code': '94607',
        'phone': '+1-555-0100',
        'website': None,
        'latitude': 37.8,
        'longitude': -122.2,
        'services': ['delivery'],
    }


def test_state_filter(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries?state=CA')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['data'][0]['state'] == 'CA'
    sql = db_pool.conn.last_sql or ''
    # Plan 29-14: state/license_type/type now accept multi via ANY($N)
    assert 'd.state = ANY(' in sql
    assert ['CA'] in db_pool.conn.last_args


def test_export_csv(client, db_pool):
    db_pool.conn.cursor_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    # export uses fetch() for the rows; cursor_rows is unused by our fake.
    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries/export?state=CA')
    assert r.status_code == 200
    ctype = r.headers.get('content-type', '')
    assert ctype.startswith('text/csv'), f'Content-Type: {ctype!r}'
    body = r.text
    first_line = body.splitlines()[0]
    # D-30 columns present (email + payment_methods removed 2026-04-29)
    for col in [
        'name', 'type', 'license_type', 'address', 'city', 'state',
        'zip_code', 'phone', 'website', 'latitude', 'longitude',
        'services',
    ]:
        assert col in first_line, f'missing column: {col}'
    # Confirm the security followup: neither column leaks via CSV
    assert 'email' not in first_line
    assert 'payment_methods' not in first_line


def test_export_csv_include_hours(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries/export?state=CA&include_hours=true')
    assert r.status_code == 200
    first_line = r.text.splitlines()[0]
    for col in ['hours_mon', 'hours_tue', 'hours_sun']:
        assert col in first_line


# --- Plan 28-07: /api/dispensaries/geojson (bulk FeatureCollection) ---


def test_geojson_happy_path(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries/geojson')
    assert r.status_code == 200, r.text
    assert r.headers.get('content-type', '').startswith('application/json')
    # Phase 36 P5.4: edge-cacheable for 1h with 1h stale-while-revalidate
    # (raised from 5min — process-local cache + nightly warm task make
    # the longer TTL safe).
    assert 'max-age=3600' in r.headers.get('cache-control', '')
    assert 'stale-while-revalidate=3600' in r.headers.get('cache-control', '')
    assert r.headers.get('vary', '') == 'Accept-Encoding'
    body = r.json()
    assert body['type'] == 'FeatureCollection'
    assert len(body['features']) == 1
    f = body['features'][0]
    assert f['type'] == 'Feature'
    assert f['geometry']['type'] == 'Point'
    # RFC 7946 §3.1.1: [longitude, latitude] — NOT [lat, lon]
    assert f['geometry']['coordinates'] == [-122.2, 37.8]
    assert f['properties']['id'] == 'd1'
    assert f['properties']['name'] == 'Example Leaf'
    assert f['properties']['state'] == 'CA'
    assert f['properties']['city'] == 'Oakland'
    assert f['properties']['license_type'] == 'adult-use'
    assert f['properties']['type'] == 'dispensary'
    # Lean payload — hours/services NOT included
    assert 'hours' not in f['properties']
    assert 'services' not in f['properties']
    # WHERE clause excludes null coordinates
    sql = db_pool.conn.last_sql or ''
    assert 'd.latitude IS NOT NULL' in sql
    assert 'd.longitude IS NOT NULL' in sql


def test_geojson_state_filter(client, db_pool):
    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries/geojson?state=CA')
    assert r.status_code == 200, r.text
    sql = db_pool.conn.last_sql or ''
    # Multi-state convention (D-29) — state = ANY($N)
    assert 'd.state = ANY(' in sql
    # Arg is the list of states, not individual scalars
    assert ['CA'] in db_pool.conn.last_args


def test_geojson_empty_result(client, db_pool):
    # No rows → empty FeatureCollection, still 200 with cache headers
    db_pool.conn.fetch_rows = []
    r = client.get('/api/dispensaries/geojson')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['type'] == 'FeatureCollection'
    assert body['features'] == []
    # WHERE clause still guards null coords
    sql = db_pool.conn.last_sql or ''
    assert 'd.latitude IS NOT NULL' in sql
    assert 'd.longitude IS NOT NULL' in sql
    # Cache header present even on empty result (edge cache still useful)
    assert 'max-age=3600' in r.headers.get('cache-control', '')


# --- Phase 36 D5: R2 read path on cache miss --------------------------------


def test_geojson_serves_from_r2_when_present(client, db_pool, monkeypatch):
    """When R2 returns bytes, the endpoint serves them without hitting Postgres."""
    import gzip as _gz

    payload = {'type': 'FeatureCollection', 'features': [{'from': 'r2'}]}
    canned = _gz.compress(json.dumps(payload).encode('utf-8'))

    async def _fake_get(key, **kwargs):
        assert key == 'dispensaries/geojson/all.json.gz'
        return canned

    from api.services.r2 import client as r2_client
    monkeypatch.setattr(r2_client, 'get_object', _fake_get)
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '1')

    # If the endpoint accidentally hits SQL, fetch_rows is empty so we'd
    # see features=[]; the assert on 'from': 'r2' proves the R2 path won.
    db_pool.conn.fetch_rows = []
    r = client.get('/api/dispensaries/geojson')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['features'] == [{'from': 'r2'}]
    # No SQL was issued
    assert db_pool.conn.last_sql is None


def test_geojson_falls_back_to_db_when_r2_returns_none(client, db_pool, monkeypatch):
    """R2 miss (None) → in-process build path runs the SQL query."""
    async def _fake_get(key, **kwargs):
        return None

    from api.services.r2 import client as r2_client
    monkeypatch.setattr(r2_client, 'get_object', _fake_get)
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '1')

    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries/geojson')
    assert r.status_code == 200
    body = r.json()
    assert len(body['features']) == 1
    # SQL was issued
    sql = db_pool.conn.last_sql or ''
    assert 'd.latitude IS NOT NULL' in sql


def test_geojson_skips_r2_when_disabled(client, db_pool, monkeypatch):
    """GEOJSON_R2_ENABLED=0 short-circuits; falls straight to DB."""
    called = {'n': 0}

    async def _fake_get(key, **kwargs):
        called['n'] += 1
        return b'should-not-be-used'

    from api.services.r2 import client as r2_client
    monkeypatch.setattr(r2_client, 'get_object', _fake_get)
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '0')

    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries/geojson')
    assert r.status_code == 200
    assert called['n'] == 0


def test_geojson_skips_r2_for_filtered_query(client, db_pool, monkeypatch):
    """Filtered queries (state/license_type) bypass R2 entirely."""
    called = {'n': 0}

    async def _fake_get(key, **kwargs):
        called['n'] += 1
        return None

    from api.services.r2 import client as r2_client
    monkeypatch.setattr(r2_client, 'get_object', _fake_get)
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '1')

    db_pool.conn.fetch_rows = [_fake_disp('d1', 'Example Leaf', 'CA')]
    r = client.get('/api/dispensaries/geojson?state=CA')
    assert r.status_code == 200
    assert called['n'] == 0  # filtered → R2 never consulted
