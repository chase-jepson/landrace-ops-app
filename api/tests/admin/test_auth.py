"""Auth-gate tests for /api/admin/* (Plan 33-09).

Coverage:
  - require_admin returns 401 when no Bearer header is sent.
  - require_admin returns 401 when header is malformed (Basic, raw token).
  - require_admin returns 403 when JWT user_role claim is missing AND
    user_profiles.role is not 'admin' (DB fallback path).
  - require_admin passes when JWT user_role == 'admin' (no DB hit).
  - require_admin passes when claim is missing but user_profiles.role = 'admin'.
  - JWKS cache is refetched after eviction (rotation simulation).

The 401/403 tests target a real route (``/api/admin/kpis``) so the FastAPI
dependency wiring is exercised end-to-end. JWKS tests poke the cache
directly because Supabase does not expose a deterministic rotation hook.
"""
from __future__ import annotations

import time

import pytest
from fastapi import HTTPException

from api.tests.test_compare_routes._helpers import auth_headers


# ---------------------------------------------------------------------------
# 401 — missing / malformed bearer
# ---------------------------------------------------------------------------


def test_kpis_no_bearer_returns_401(client):
    """No Authorization header → 401 at current_user (before require_admin runs)."""
    resp = client.get('/api/admin/kpis')
    assert resp.status_code == 401
    body = resp.json()
    assert body['detail']['code'] == 'unauthenticated'


def test_kpis_basic_auth_returns_401(client):
    """Authorization: Basic ... is rejected before signature verification."""
    resp = client.get(
        '/api/admin/kpis',
        headers={'Authorization': 'Basic abc123'},
    )
    assert resp.status_code == 401


def test_kpis_raw_token_returns_401(client):
    """Authorization without the ``Bearer `` prefix is rejected."""
    resp = client.get(
        '/api/admin/kpis',
        headers={'Authorization': 'eyJhbGciOiJIUzI1NiJ9.foo.bar'},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_require_admin_unit_rejects_no_header():
    """Direct unit-level invocation of require_admin → 401 on missing bearer."""
    from api.auth import current_user

    with pytest.raises(HTTPException) as exc:
        await current_user(authorization=None)
    assert exc.value.status_code == 401


# ---------------------------------------------------------------------------
# 403 — valid JWT, non-admin
# ---------------------------------------------------------------------------


def test_kpis_nonadmin_returns_403(client, db_pool):
    """Valid HS256 JWT (no user_role claim) + user_profiles.role IS NULL → 403.

    The fake pool returns ``fetchval_value=None`` by default — exactly the
    shape of a row that exists but has no admin role.
    """
    db_pool.conn.fetchval_value = None  # user_profiles.role lookup → None
    resp = client.get('/api/admin/kpis', headers=auth_headers())
    assert resp.status_code == 403
    body = resp.json()
    assert body['detail']['code'] == 'admin_only'
    assert body['detail']['error'] == 'admin_required'


def test_kpis_explicit_nonadmin_role_returns_403(client, db_pool):
    """Valid JWT, user_profiles.role = 'operator' (not admin) → 403."""
    db_pool.conn.fetchval_value = 'operator'
    resp = client.get('/api/admin/kpis', headers=auth_headers())
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# JWT user_role claim — 33-02 fast path
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_require_admin_jwt_claim_is_authoritative():
    """When user_role='admin' is on the JWT, require_admin returns without DB hit."""
    from api.auth import require_admin

    # Pool fixture is irrelevant — DB should not be queried on the fast path.
    class _ExplodingPool:
        def acquire(self):
            raise AssertionError('require_admin must NOT hit the DB on fast path')

    user = {
        'id': '00000000-0000-0000-0000-000000000001',
        'email': 'admin@example.com',
        'user_role': 'admin',
    }
    admin = await require_admin(user=user, pool=_ExplodingPool())
    assert admin.id == user['id']
    assert admin.email == 'admin@example.com'


@pytest.mark.asyncio
async def test_require_admin_db_fallback_passes_when_role_admin(db_pool):
    """No claim on JWT, but user_profiles.role='admin' → fallback passes."""
    from api.auth import require_admin

    db_pool.conn.fetchval_value = 'admin'
    user = {
        'id': '00000000-0000-0000-0000-000000000001',
        'email': 'admin@example.com',
        'user_role': None,
    }
    admin = await require_admin(user=user, pool=db_pool)
    assert admin.id == user['id']


@pytest.mark.asyncio
async def test_require_admin_db_fallback_rejects_when_role_missing(db_pool):
    """No claim, user_profiles.role IS NULL → 403."""
    from api.auth import require_admin

    db_pool.conn.fetchval_value = None
    user = {
        'id': '00000000-0000-0000-0000-000000000001',
        'email': 'user@example.com',
        'user_role': None,
    }
    with pytest.raises(HTTPException) as exc:
        await require_admin(user=user, pool=db_pool)
    assert exc.value.status_code == 403


# ---------------------------------------------------------------------------
# JWKS rotation — cache eviction triggers refetch
# ---------------------------------------------------------------------------


def test_jwks_cache_refetches_after_ttl_expiry(monkeypatch):
    """A cached key with an expired TTL is dropped and re-fetched.

    We don't actually hit the network — we monkeypatch ``urlopen`` so the
    refetch path is exercised purely in-process. The first call seeds the
    cache; the second call advances time past the TTL and verifies a new
    fetch is triggered.
    """
    import api.auth as auth_mod

    fetch_count = {'n': 0}

    fake_jwks_doc = {
        'keys': [
            {
                'kty': 'oct',
                # Symmetric JWK — minimal valid shape for PyJWK (k must be
                # base64url-encoded). We only assert the cache flow, not the
                # actual signature verification, so any valid PyJWK works.
                'kid': 'test-kid-1',
                'k': 'c29tZS1zZWNyZXQta2V5LWZvci10ZXN0aW5nLW9ubHk',
                'alg': 'HS256',
            },
        ],
    }

    class _FakeResp:
        def __init__(self, body: bytes):
            self._body = body

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def read(self) -> bytes:
            return self._body

    def _fake_urlopen(_url, timeout=None):
        import json as _json

        fetch_count['n'] += 1
        return _FakeResp(_json.dumps(fake_jwks_doc).encode())

    # Need SUPABASE_URL to be set so _jwks_url() returns non-None.
    monkeypatch.setenv('SUPABASE_URL', 'https://test.supabase.co')
    monkeypatch.setattr(auth_mod.urllib.request, 'urlopen', _fake_urlopen)

    # Reset the cache; the fixture-style approach (clear at end) keeps the
    # rest of the suite isolated even though _jwks_cache is module-global.
    saved = dict(auth_mod._jwks_cache)
    auth_mod._jwks_cache.clear()
    try:
        # First call → fetch.
        key1 = auth_mod._fetch_jwks_key('test-kid-1')
        assert fetch_count['n'] == 1
        # Second call → still cached (TTL not elapsed).
        key2 = auth_mod._fetch_jwks_key('test-kid-1')
        assert fetch_count['n'] == 1
        assert key1 is key2

        # Now expire the cache entry by rewriting its expiry timestamp.
        cached = auth_mod._jwks_cache['test-kid-1']
        auth_mod._jwks_cache['test-kid-1'] = (cached[0], time.time() - 1.0)

        # Third call → refetch.
        auth_mod._fetch_jwks_key('test-kid-1')
        assert fetch_count['n'] == 2
    finally:
        auth_mod._jwks_cache.clear()
        auth_mod._jwks_cache.update(saved)


def test_jwks_unknown_kid_raises_401(monkeypatch):
    """Token signed by a kid not in the JWKS document → 401."""
    import api.auth as auth_mod

    fake_jwks_doc = {
        'keys': [
            {
                'kty': 'oct',
                'kid': 'real-kid',
                'k': 'c29tZS1zZWNyZXQta2V5LWZvci10ZXN0aW5nLW9ubHk',
                'alg': 'HS256',
            },
        ],
    }

    class _FakeResp:
        def __init__(self, body: bytes):
            self._body = body

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def read(self) -> bytes:
            return self._body

    def _fake_urlopen(_url, timeout=None):
        import json as _json

        return _FakeResp(_json.dumps(fake_jwks_doc).encode())

    monkeypatch.setenv('SUPABASE_URL', 'https://test.supabase.co')
    monkeypatch.setattr(auth_mod.urllib.request, 'urlopen', _fake_urlopen)

    saved = dict(auth_mod._jwks_cache)
    auth_mod._jwks_cache.clear()
    try:
        with pytest.raises(HTTPException) as exc:
            auth_mod._fetch_jwks_key('phantom-kid')
        assert exc.value.status_code == 401
    finally:
        auth_mod._jwks_cache.clear()
        auth_mod._jwks_cache.update(saved)
