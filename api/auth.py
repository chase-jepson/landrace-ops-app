"""Supabase JWT verification dependencies (Plan 32-07, extended by Plan 33-09).

`current_user` parses the `Authorization: Bearer ...` header, verifies the
JWT, and returns a minimal user dict with `id` (the `sub` claim), `email`,
and `user_role` (when the Custom Access Token hook from plan 33-02 has
stamped the claim).

Supports both JWT algorithms Supabase projects may issue:
- HS256 (legacy) — shared secret in SUPABASE_JWT_SECRET
- ES256 / RS256 (current default since 2026) — project-specific JWKS fetched
  from `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` and cached per `kid`.

`require_admin` (Plan 33-09) layers on top with a two-tier check:
  1. JWT `user_role` claim is authoritative when present (set by the
     33-02 Custom Access Token hook). This is the fast path — no DB hit.
  2. Fallback to a `user_profiles.role` lookup when the claim is absent —
     defense-in-depth against unstamped JWTs (e.g., during the rollout
     window before 33-02 is enabled, or for tokens issued by other paths).

D-11: this dep uses the JWT-role asyncpg pool, not service_role. RLS is a
second-layer check on every admin read.

We use PyJWT (already a direct dep in pyproject.toml).
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass

import jwt  # PyJWT
from fastapi import Depends, Header, HTTPException

from api.db import get_pool


SUPABASE_JWT_AUD = 'authenticated'

# JWKS cache: {kid: (key_obj, expires_ts)}. TTL is 10 minutes — short enough
# to pick up key rotations, long enough to avoid hammering the endpoint.
_JWKS_TTL_SECONDS = 600
_jwks_cache: dict[str, tuple[jwt.PyJWK, float]] = {}


def _jwt_secret() -> str | None:
    """Legacy HS256 shared secret. May be absent on projects using JWKS only."""
    return os.environ.get('SUPABASE_JWT_SECRET')


def _jwks_url() -> str | None:
    base = os.environ.get('SUPABASE_URL')
    if not base:
        return None
    return f'{base.rstrip("/")}/auth/v1/.well-known/jwks.json'


def _fetch_jwks_key(kid: str) -> jwt.PyJWK:
    """Fetch the signing key for the given `kid` from the project's JWKS.

    Cached for _JWKS_TTL_SECONDS per `kid`. Synchronous fetch inside an async
    request handler is acceptable here because this runs at most once per
    TTL per kid; PyJWT's JWKS client is synchronous anyway.
    """
    cached = _jwks_cache.get(kid)
    if cached and cached[1] > time.time():
        return cached[0]
    url = _jwks_url()
    if not url:
        raise HTTPException(
            500,
            {'error': 'jwks_misconfigured', 'code': 'server_config'},
        )
    try:
        with urllib.request.urlopen(url, timeout=5.0) as resp:
            jwks_doc = json.loads(resp.read().decode('utf-8'))
    except (urllib.error.URLError, json.JSONDecodeError) as e:
        raise HTTPException(
            500,
            {'error': f'jwks_fetch_failed: {e}', 'code': 'server_config'},
        ) from e
    for jwk in jwks_doc.get('keys', []):
        if jwk.get('kid') == kid:
            key_obj = jwt.PyJWK(jwk)
            _jwks_cache[kid] = (key_obj, time.time() + _JWKS_TTL_SECONDS)
            return key_obj
    raise HTTPException(
        401,
        {'error': f'jwt_kid_not_found: {kid}', 'code': 'unauthenticated'},
    )


async def current_user(authorization: str | None = Header(default=None)) -> dict:
    """Resolve a Supabase JWT bearer token to a user dict.

    Returns `{id, email}`. Raises 401 on missing/invalid/expired token.
    """
    if not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(
            401,
            {'error': 'missing_bearer', 'code': 'unauthenticated'},
        )
    token = authorization[len('Bearer '):]

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as e:
        raise HTTPException(
            401,
            {'error': f'invalid_jwt_header: {e}', 'code': 'unauthenticated'},
        ) from e

    alg = header.get('alg')
    kid = header.get('kid')
    claims: dict

    if alg == 'HS256':
        # Legacy shared-secret path.
        secret = _jwt_secret()
        if not secret:
            raise HTTPException(
                500,
                {'error': 'jwt_misconfigured', 'code': 'server_config'},
            )
        try:
            claims = jwt.decode(
                token, secret, algorithms=['HS256'], audience=SUPABASE_JWT_AUD,
            )
        except jwt.PyJWTError as e:
            raise HTTPException(
                401,
                {'error': f'invalid_jwt: {e}', 'code': 'unauthenticated'},
            ) from e
    elif alg in ('ES256', 'RS256'):
        # Asymmetric path — look up the signing key from the project's JWKS.
        if not kid:
            raise HTTPException(
                401,
                {'error': 'jwt_missing_kid', 'code': 'unauthenticated'},
            )
        key = _fetch_jwks_key(kid)
        try:
            claims = jwt.decode(
                token, key.key, algorithms=[alg], audience=SUPABASE_JWT_AUD,
            )
        except jwt.PyJWTError as e:
            raise HTTPException(
                401,
                {'error': f'invalid_jwt: {e}', 'code': 'unauthenticated'},
            ) from e
    else:
        raise HTTPException(
            401,
            {'error': f'unsupported_alg: {alg}', 'code': 'unauthenticated'},
        )

    sub = claims.get('sub')
    if not sub:
        raise HTTPException(
            401,
            {'error': 'jwt_missing_sub', 'code': 'unauthenticated'},
        )
    # `user_role` is stamped by the Plan 33-02 Custom Access Token hook.
    # Absent for tokens issued before the hook is enabled — `require_admin`
    # falls back to the DB lookup in that case.
    return {
        'id': sub,
        'email': claims.get('email'),
        'user_role': claims.get('user_role'),
    }


async def current_user_optional(
    authorization: str | None = Header(default=None),
) -> dict | None:
    """Like ``current_user`` but returns ``None`` when no auth is present.

    Use this on endpoints that accept either a Supabase session OR an
    alternate proof-of-authorization (e.g. a short-lived HMAC token). When
    the caller sends no Authorization header at all, this returns ``None``
    so the route can fall through to the alternate path. When the header
    IS present but invalid/expired, the wrapped ``current_user`` still
    raises 401 — partial / malformed auth is never silently downgraded
    to anonymous.
    """
    if authorization is None:
        return None
    return await current_user(authorization=authorization)


@dataclass
class AdminUser:
    """Plan 33-09: typed admin principal returned by `require_admin`.

    Kept thin on purpose — handlers should not bind to extra fields. The
    same shape is consumed by the test suite (api/tests/admin/).
    """

    id: str
    email: str | None = None


async def require_admin(
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> AdminUser:
    """Raise 403 unless the principal is an admin.

    Two-tier check (Plan 33-09):
      1. JWT `user_role` claim — authoritative when present (set by the
         33-02 Custom Access Token hook). Fast path; no DB hit.
      2. Fallback: `user_profiles.role` lookup — defense-in-depth for
         tokens issued before the hook is enabled, or in the rare case
         the hook runs but the claim is missing.

    Returns an `AdminUser` so handlers can bind to typed fields. Existing
    callers that rely on the legacy dict return shape (e.g., `admin_runs.py`
    declares its own local `require_admin` that returns a dict) are
    unaffected — this is a new function in spirit, even though it shares
    the name.
    """
    # Tier 1: JWT claim authoritative.
    if user.get('user_role') == 'admin':
        return AdminUser(id=user['id'], email=user.get('email'))
    # Tier 2: DB fallback when claim is missing or non-admin.
    async with pool.acquire() as conn:
        role = await conn.fetchval(
            'SELECT role FROM user_profiles WHERE user_id = $1::uuid',
            user['id'],
        )
    if role != 'admin':
        raise HTTPException(
            403,
            {'error': 'admin_required', 'code': 'admin_only'},
        )
    return AdminUser(id=user['id'], email=user.get('email'))


__all__ = [
    'AdminUser',
    'current_user',
    'current_user_optional',
    'require_admin',
]
