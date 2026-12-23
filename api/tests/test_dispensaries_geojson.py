"""Wave 11 (ECC test-coverage M-8) — pin the geojson handler row cap and
FeatureCollection shape contract.

Tied to api/01 H-4 + the original ``dispensaries_geojson``
handler had no LIMIT clause, which let an unbounded scan pin a single
asyncpg pool slot under cold-cache conditions. The fix added a
``_BULK_ROW_CAP`` = 50000 ceiling and an ``ORDER BY d.state, d.city, d.id``
to make the cap deterministic (api/routers/dispensaries.py:463-472).

These tests pin both:
  - the row-cap behavior (the LIMIT clause is present + is the documented
    constant),
  - the FeatureCollection shape: ``type``, ``features``, per-feature
    ``geometry``, ``properties`` (the audit calls this out explicitly).

The happy-path/state-filter/empty-result tests already in
``test_dispensaries.py`` cover most of the shape but they don't lock in
the LIMIT — a future refactor that drops the ceiling would not fail any
existing test.
"""
from __future__ import annotations

import pytest


@pytest.fixture(autouse=True)
def _clear_geojson_cache():
    """Geojson cache is process-local — clear between tests so each
    request actually hits the SQL builder we're asserting on."""
    from api.routers.dispensaries import _geojson_cache
    _geojson_cache.clear()
    yield
    _geojson_cache.clear()


def _row(did: str, name: str, *, state: str = 'CA', city: str = 'Oakland') -> dict:
    return {
        'id': did,
        'name': name,
        'state': state,
        'city': city,
        'license_type': 'adult-use',
        'type': 'dispensary',
        'latitude': 37.8,
        'longitude': -122.2,
    }


# ---------------------------------------------------------------------------
# Row-cap (api/01 H-4 + Phase 3.2 H-2)
# ---------------------------------------------------------------------------


def test_geojson_query_includes_documented_row_cap(client, db_pool, monkeypatch):
    """The geojson SQL must contain ``LIMIT 50000`` (the documented
    ``_BULK_ROW_CAP``). Disable R2 so we exercise the in-process build
    path — the cap only matters there."""
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '0')
    db_pool.conn.fetch_rows = [_row('d1', 'Example Leaf')]

    resp = client.get('/api/dispensaries/geojson')
    assert resp.status_code == 200, resp.text
    sql = db_pool.conn.last_sql or ''
    # Pin the cap constant — if someone bumps _BULK_ROW_CAP this test
    # will need to be updated alongside the change.
    assert 'LIMIT 50000' in sql


def test_geojson_query_orders_for_deterministic_cap(client, db_pool, monkeypatch):
    """``ORDER BY d.state, d.city, d.id`` is required for the LIMIT to
    return a deterministic slice across requests (otherwise pagination
    of the truncated set would be undefined)."""
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '0')
    db_pool.conn.fetch_rows = []

    resp = client.get('/api/dispensaries/geojson')
    assert resp.status_code == 200
    sql = (db_pool.conn.last_sql or '').lower()
    # All three sort keys must be present, in the documented order.
    assert 'order by d.state, d.city, d.id' in sql


def test_geojson_caps_response_to_bulk_row_cap_when_db_returns_more(
    client, db_pool, monkeypatch,
):
    """Even if the DB hands back more rows than the cap allows (e.g. a
    misconfigured pooler ignored LIMIT, or a future refactor regressed
    it), the SQL we issued MUST include the cap. We can't assert on the
    response length directly — asyncpg trusts whatever the DB returned —
    but we can assert that the handler's SQL did its job."""
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '0')
    # Fake DB pretends to ignore LIMIT and returns 60K rows.
    db_pool.conn.fetch_rows = [
        _row(f'd{i}', f'Store {i}') for i in range(60_000)
    ]

    resp = client.get('/api/dispensaries/geojson')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    assert 'LIMIT 50000' in sql
    body = resp.json()
    # FeatureCollection still wraps the (uncooperative) result set —
    # this asserts the handler doesn't itself silently truncate (the cap
    # belongs in SQL, not Python).
    assert body['type'] == 'FeatureCollection'
    assert len(body['features']) == 60_000


# ---------------------------------------------------------------------------
# FeatureCollection shape contract
# ---------------------------------------------------------------------------


def test_geojson_feature_collection_shape(client, db_pool, monkeypatch):
    """RFC 7946 envelope: top-level ``type``: ``FeatureCollection`` and
    ``features`` array. Each feature has ``type``: ``Feature``,
    a ``geometry`` object (``type``: ``Point``, ``coordinates`` =
    ``[lon, lat]``), and a ``properties`` object with the documented
    keys."""
    monkeypatch.setenv('GEOJSON_R2_ENABLED', '0')
    db_pool.conn.fetch_rows = [
        _row('d1', 'Example Leaf', state='CA', city='Oakland'),
    ]

    resp = client.get('/api/dispensaries/geojson')
    assert resp.status_code == 200
    body = resp.json()

    assert body['type'] == 'FeatureCollection'
    assert isinstance(body['features'], list)
    assert len(body['features']) == 1

    feat = body['features'][0]
    assert feat['type'] == 'Feature'

    geom = feat['geometry']
    assert geom['type'] == 'Point'
    # RFC 7946 §3.1.1: [longitude, latitude] axis order.
    assert geom['coordinates'] == [-122.2, 37.8]
    assert isinstance(geom['coordinates'][0], float)
    assert isinstance(geom['coordinates'][1], float)

    props = feat['properties']
    # Lean property contract — id/name/state/city/license_type/type only.
    assert set(props.keys()) == {
        'id', 'name', 'state', 'city', 'license_type', 'type',
    }
    assert props['id'] == 'd1'
    assert props['name'] == 'Example Leaf'
    assert props['state'] == 'CA'
    assert props['city'] == 'Oakland'
    assert props['license_type'] == 'adult-use'
    assert props['type'] == 'dispensary'
