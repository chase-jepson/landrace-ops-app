"""Auth JWT coverage — targets the branches uncovered in Phase 4 audit.

Uncovered lines in api/auth.py (baseline: 79%):
  56   — _jwks_url() returns None when SUPABASE_URL is not set
  72   — _fetch_jwks_key() returns from the in-memory cache hit
  79-80 — _fetch_jwks_key() raises 500 when urlopen fails (URLError)
  109-110 — current_user raises 401 when jwt.get_unverified_header fails
  123   — current_user raises 500 when HS256 secret is missing
  136-154 — ES256/RS256 path (missing kid → 401, JWKS lookup, decode failure)
  161   — current_user raises 401 when sub claim is absent

Each test function is independent, uses only stdlib mocks, and touches no
live network or Supabase infrastructure.
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
from typing import Any
from unittest.mock import MagicMock, patch

import jwt
import pytest

# Ensure these env defaults are set before api.auth is imported in any test session.
os.environ.setdefault(
    "SUPABASE_JWT_SECRET",
    "test-secret-do-not-use-in-prod-0123456789abcdef",
)
os.environ.setdefault("SUPABASE_URL", "https://fake.supabase.co")


# ---------------------------------------------------------------------------
# Helper: build a minimal HS256 bearer token (no DB needed)
# ---------------------------------------------------------------------------


def _hs256_token(
    *,
    sub: str = "user-1",
    aud: str = "authenticated",
    alg: str = "HS256",
    extra: dict | None = None,
) -> str:
    claims: dict[str, Any] = {"sub": sub, "aud": aud, **(extra or {})}
    return jwt.encode(
        claims,
        os.environ["SUPABASE_JWT_SECRET"],
        algorithm=alg,
    )


def _bearer(token: str) -> str:
    return f"Bearer {token}"


# ---------------------------------------------------------------------------
# _jwks_url() — line 56: returns None when SUPABASE_URL missing
# ---------------------------------------------------------------------------


def test_jwks_url_returns_none_when_supabase_url_not_set(monkeypatch: Any) -> None:
    """When SUPABASE_URL is absent, _jwks_url() must return None (not crash)."""
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    import importlib

    import api.auth as auth_mod

    # Force re-evaluation of the function (it reads env at call time).
    result = auth_mod._jwks_url()
    assert result is None


# ---------------------------------------------------------------------------
# _fetch_jwks_key() — line 72: cache hit path
# ---------------------------------------------------------------------------


def test_fetch_jwks_key_returns_cached_key_without_network_call() -> None:
    """If a valid cached entry exists, _fetch_jwks_key() returns it immediately
    without touching the network."""
    import api.auth as auth_mod

    # Build a minimal fake PyJWK object.
    fake_key = MagicMock(spec=jwt.PyJWK)
    kid = "cached-kid-test"
    # Plant entry with an expiry well in the future.
    auth_mod._jwks_cache[kid] = (fake_key, time.time() + 600)

    with patch("urllib.request.urlopen") as mock_urlopen:
        result = auth_mod._fetch_jwks_key(kid)

    assert result is fake_key
    mock_urlopen.assert_not_called()

    # Cleanup so other tests are not affected.
    del auth_mod._jwks_cache[kid]


# ---------------------------------------------------------------------------
# _fetch_jwks_key() — lines 79-80: URLError raises 500
# ---------------------------------------------------------------------------


def test_fetch_jwks_key_raises_500_on_url_error(monkeypatch: Any) -> None:
    """A network failure during JWKS fetch must surface as HTTP 500."""
    import api.auth as auth_mod
    from fastapi import HTTPException

    # Remove any cached key for this kid.
    auth_mod._jwks_cache.pop("net-err-kid", None)

    monkeypatch.setenv("SUPABASE_URL", "https://fake.supabase.co")

    with patch(
        "urllib.request.urlopen",
        side_effect=urllib.error.URLError("simulated network failure"),
    ):
        with pytest.raises(HTTPException) as exc_info:
            auth_mod._fetch_jwks_key("net-err-kid")

    assert exc_info.value.status_code == 500
    assert "jwks_fetch_failed" in exc_info.value.detail["error"]


def test_fetch_jwks_key_raises_500_on_json_decode_error(monkeypatch: Any) -> None:
    """A malformed JWKS response body surfaces as HTTP 500."""
    import api.auth as auth_mod
    from fastapi import HTTPException

    auth_mod._jwks_cache.pop("bad-json-kid", None)

    monkeypatch.setenv("SUPABASE_URL", "https://fake.supabase.co")

    # Simulate urlopen returning invalid JSON.
    fake_response = MagicMock()
    fake_response.__enter__ = lambda s: s
    fake_response.__exit__ = MagicMock(return_value=False)
    fake_response.read.return_value = b"not-valid-json!!!"

    with patch("urllib.request.urlopen", return_value=fake_response):
        with pytest.raises(HTTPException) as exc_info:
            auth_mod._fetch_jwks_key("bad-json-kid")

    assert exc_info.value.status_code == 500
    assert "jwks_fetch_failed" in exc_info.value.detail["error"]


def test_fetch_jwks_key_raises_401_when_kid_not_in_jwks(monkeypatch: Any) -> None:
    """When the JWKS endpoint returns a valid document but the `kid` is not
    present, _fetch_jwks_key() must raise 401 (not 500)."""
    import api.auth as auth_mod
    from fastapi import HTTPException

    auth_mod._jwks_cache.pop("missing-kid", None)

    monkeypatch.setenv("SUPABASE_URL", "https://fake.supabase.co")

    fake_response = MagicMock()
    fake_response.__enter__ = lambda s: s
    fake_response.__exit__ = MagicMock(return_value=False)
    # Document has a different kid, not the one we're requesting.
    fake_response.read.return_value = json.dumps(
        {"keys": [{"kid": "some-other-kid", "kty": "RSA"}]}
    ).encode()

    with patch("urllib.request.urlopen", return_value=fake_response):
        with pytest.raises(HTTPException) as exc_info:
            auth_mod._fetch_jwks_key("missing-kid")

    assert exc_info.value.status_code == 401
    assert "jwt_kid_not_found" in exc_info.value.detail["error"]


# ---------------------------------------------------------------------------
# current_user — lines 109-110: malformed JWT header raises 401
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_current_user_raises_401_on_malformed_jwt_header() -> None:
    """A token that isn't valid JWT at all (bad header bytes) must return 401
    with code 'unauthenticated' and error starting with 'invalid_jwt_header'."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization="Bearer not.a.real.jwt.!!!!")

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail["error"].startswith("invalid_jwt_header")
    assert exc_info.value.detail["code"] == "unauthenticated"


# ---------------------------------------------------------------------------
# current_user — line 123: HS256 path but SUPABASE_JWT_SECRET missing → 500
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_current_user_raises_500_when_hs256_secret_missing(
    monkeypatch: Any,
) -> None:
    """When the token header advertises HS256 but SUPABASE_JWT_SECRET is not set,
    current_user must return 500 (server misconfiguration, not client error)."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    # Build a structurally valid HS256 token with a known secret, then tell
    # the module that the secret is absent.
    token = _hs256_token()
    monkeypatch.delenv("SUPABASE_JWT_SECRET", raising=False)
    monkeypatch.setattr(auth_mod, "_jwt_secret", lambda: None)

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization=_bearer(token))

    assert exc_info.value.status_code == 500
    assert exc_info.value.detail["error"] == "jwt_misconfigured"
    assert exc_info.value.detail["code"] == "server_config"


# ---------------------------------------------------------------------------
# current_user — ES256/RS256 path (lines 136-154)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_current_user_raises_401_for_es256_token_missing_kid(
    monkeypatch: Any,
) -> None:
    """ES256 token with no `kid` in the header must return 401 'jwt_missing_kid'."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    # Craft a token whose header claims ES256 but has no kid.
    # We'll inject an override into get_unverified_header so no real crypto is needed.
    monkeypatch.setattr(
        jwt,
        "get_unverified_header",
        lambda _token: {"alg": "ES256"},  # no kid
    )

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization="Bearer any.fake.token")

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail["error"] == "jwt_missing_kid"


@pytest.mark.asyncio
async def test_current_user_raises_401_for_es256_invalid_signature(
    monkeypatch: Any,
) -> None:
    """For ES256 tokens, if decode raises PyJWTError, current_user must return
    401 'invalid_jwt'."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    # Inject a fake key object returned by _fetch_jwks_key.
    fake_key = MagicMock()
    fake_key.key = MagicMock()

    monkeypatch.setattr(auth_mod, "_fetch_jwks_key", lambda kid: fake_key)
    monkeypatch.setattr(
        jwt,
        "get_unverified_header",
        lambda _token: {"alg": "ES256", "kid": "test-kid"},
    )
    monkeypatch.setattr(
        jwt,
        "decode",
        MagicMock(side_effect=jwt.exceptions.InvalidSignatureError("bad sig")),
    )

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization="Bearer any.fake.token")

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail["error"].startswith("invalid_jwt")


# ---------------------------------------------------------------------------
# current_user — line 161: sub claim absent → 401
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_current_user_raises_401_when_sub_claim_absent() -> None:
    """A structurally valid, correctly-signed JWT with no 'sub' claim must
    return 401 'jwt_missing_sub'."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    # Build a token with no sub claim — PyJWT will encode it fine.
    token = jwt.encode(
        {"aud": "authenticated"},  # deliberately no 'sub'
        os.environ["SUPABASE_JWT_SECRET"],
        algorithm="HS256",
    )

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization=_bearer(token))

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail["error"] == "jwt_missing_sub"
    assert exc_info.value.detail["code"] == "unauthenticated"


# ---------------------------------------------------------------------------
# current_user — unsupported algorithm → 401
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_current_user_raises_401_for_unsupported_algorithm(
    monkeypatch: Any,
) -> None:
    """A token whose header specifies an algorithm other than HS256/ES256/RS256
    must be rejected with 401 'unsupported_alg'."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    monkeypatch.setattr(
        jwt,
        "get_unverified_header",
        lambda _token: {"alg": "none"},
    )

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization="Bearer some.fake.token")

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail["error"].startswith("unsupported_alg")


# ---------------------------------------------------------------------------
# current_user — no Authorization header
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_current_user_raises_401_with_no_header() -> None:
    """No Authorization header → 401 'missing_bearer'."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization=None)

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail["error"] == "missing_bearer"


@pytest.mark.asyncio
async def test_current_user_raises_401_without_bearer_prefix() -> None:
    """Authorization header that doesn't start with 'Bearer ' → 401."""
    from fastapi import HTTPException

    import api.auth as auth_mod

    with pytest.raises(HTTPException) as exc_info:
        await auth_mod.current_user(authorization="Token some_token")

    assert exc_info.value.status_code == 401
    assert exc_info.value.detail["error"] == "missing_bearer"


# ---------------------------------------------------------------------------
# require_admin — DB fallback path when user_role claim is absent
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_require_admin_db_fallback_grants_access_when_role_is_admin() -> None:
    """When user_role is not in the JWT, require_admin falls back to the DB.
    If the DB returns 'admin', it returns an AdminUser without raising."""
    import api.auth as auth_mod

    # Simulate a user dict with no user_role claim (token pre-dates hook).
    user_dict = {"id": "user-uuid-1", "email": "a@example.com", "user_role": None}

    class FakeConn:
        async def fetchval(self, _sql: str, *_args: Any) -> str:
            return "admin"

    class FakePool:
        def acquire(self):
            conn = FakeConn()

            class _Ctx:
                async def __aenter__(self):
                    return conn

                async def __aexit__(self, *_):
                    pass

            return _Ctx()

    result = await auth_mod.require_admin(user=user_dict, pool=FakePool())

    assert isinstance(result, auth_mod.AdminUser)
    assert result.id == "user-uuid-1"
