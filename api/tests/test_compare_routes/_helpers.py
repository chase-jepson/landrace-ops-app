"""Shared helpers for the /api/compare/* route tests.

Builds Supabase-style JWTs so the current_user dependency parses them without
hitting live infrastructure. A deterministic TEST_JWT_SECRET is injected into
the process env before any api.auth import fires.
"""
from __future__ import annotations

import os
import uuid

# Must set the secret BEFORE api.auth imports. conftest sets default env for
# SUPABASE_POOLER_URL; this module does the same for SUPABASE_JWT_SECRET.
os.environ.setdefault(
    'SUPABASE_JWT_SECRET',
    # 40+ char secret keeps PyJWT's InsecureKeyLengthWarning quiet.
    'test-secret-do-not-use-in-prod-0123456789abcdef',
)

import jwt  # PyJWT — HS256 by default

TEST_USER_ID = '00000000-0000-4000-8000-000000000001'


def make_bearer(
    *,
    sub: str | None = None,
    email: str = 'operator@example.com',
) -> str:
    """Return a `Bearer <jwt>` header value the current_user dep will accept."""
    sub = sub or TEST_USER_ID
    token = jwt.encode(
        {'sub': sub, 'email': email, 'aud': 'authenticated'},
        os.environ['SUPABASE_JWT_SECRET'],
        algorithm='HS256',
    )
    return f'Bearer {token}'


def auth_headers(**kwargs) -> dict[str, str]:
    return {'Authorization': make_bearer(**kwargs)}


def new_uuid() -> str:
    return str(uuid.uuid4())
