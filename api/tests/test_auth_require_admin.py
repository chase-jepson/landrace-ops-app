"""Wave 11 (ECC test-coverage M-4) — `require_admin` error branches.

The audit calls out four branches of ``api.auth.require_admin`` that the
existing happy-path-heavy suite does not target individually:

  (a) no JWT presented → 401 at ``current_user`` before ``require_admin`` runs
  (b) JWT valid but ``user_profiles`` row absent → 403 from the DB fallback
  (c) JWT valid but ``is_admin`` (i.e. role) is false → 403 from the DB fallback
  (d) JWT valid signature but wrong ``aud`` claim → 401 (audience mismatch)

Coverage for (a)-(c) overlaps with ``api/tests/admin/test_auth.py`` but the
audit explicitly asks for a one-test-per-branch confirmation. (d) is the
genuinely missing branch — no existing test asserts that ``aud != 'authenticated'``
fails the verification.
"""
from __future__ import annotations

import jwt

from api.tests.test_compare_routes._helpers import auth_headers


# ---------------------------------------------------------------------------
# (a) no JWT → 401 at current_user
# ---------------------------------------------------------------------------


def test_require_admin_no_bearer_returns_401(client) -> None:
    """When the request has no Authorization header, the JWT-parsing
    ``current_user`` dependency raises 401 with code ``unauthenticated``
    BEFORE ``require_admin`` is ever invoked."""
    resp = client.get('/api/admin/kpis')
    assert resp.status_code == 401
    body = resp.json()
    assert body['detail']['code'] == 'unauthenticated'
    assert body['detail']['error'] == 'missing_bearer'


# ---------------------------------------------------------------------------
# (b) JWT valid but no user_profiles row → 403
# ---------------------------------------------------------------------------


def test_require_admin_no_user_profiles_row_returns_403(client, db_pool) -> None:
    """JWT verifies, no ``user_role`` claim → DB fallback. ``user_profiles``
    has no row for this user, so ``fetchval`` returns ``None`` → 403."""
    db_pool.conn.fetchval_value = None  # SELECT role ... → None (no row)
    resp = client.get('/api/admin/kpis', headers=auth_headers())
    assert resp.status_code == 403
    body = resp.json()
    assert body['detail']['code'] == 'admin_only'
    assert body['detail']['error'] == 'admin_required'


# ---------------------------------------------------------------------------
# (c) JWT valid but is_admin=false (role != 'admin') → 403
# ---------------------------------------------------------------------------


def test_require_admin_role_not_admin_returns_403(client, db_pool) -> None:
    """JWT verifies, no claim → DB fallback finds row with role != 'admin'.
    Specifically, role='operator' (the most common non-admin role) → 403."""
    db_pool.conn.fetchval_value = 'operator'  # explicit non-admin role
    resp = client.get('/api/admin/kpis', headers=auth_headers())
    assert resp.status_code == 403
    body = resp.json()
    assert body['detail']['code'] == 'admin_only'


# ---------------------------------------------------------------------------
# (d) JWT signed correctly but with the wrong audience → 401
# ---------------------------------------------------------------------------


def test_require_admin_bad_audience_returns_401(client) -> None:
    """A token signed with the right HS256 secret but an ``aud`` claim that
    is NOT ``authenticated`` must fail signature/claim verification with
    401 ``invalid_jwt`` — NOT pass through to the role check."""
    import os

    token = jwt.encode(
        {
            'sub': '00000000-0000-4000-8000-000000000099',
            'email': 'wrong-aud@example.com',
            # The verifier passes audience='authenticated'; this token claims
            # a different audience and PyJWT raises InvalidAudienceError.
            'aud': 'service_role',
        },
        os.environ['SUPABASE_JWT_SECRET'],
        algorithm='HS256',
    )
    resp = client.get(
        '/api/admin/kpis',
        headers={'Authorization': f'Bearer {token}'},
    )
    assert resp.status_code == 401
    body = resp.json()
    assert body['detail']['code'] == 'unauthenticated'
    # The handler wraps PyJWT's error in 'invalid_jwt: <msg>'.
    assert body['detail']['error'].startswith('invalid_jwt')
