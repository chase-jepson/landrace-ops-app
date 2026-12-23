"""Short-lived signed tokens for the print-only render route.

The PDF generator needs Playwright to load the report page without a
Supabase session cookie. Embedding the user's session would be insecure
(and Playwright doesn't have one anyway), so the API mints a single-use
HMAC token tied to a specific run_id. The print-only Next.js route
accepts the token, calls back to a public API verify endpoint, and
fetches the report payload. The token expires in 5 minutes.

Implementation is plain HMAC-SHA256 over (run_id, exp_unix), base64url
encoded. We don't reach for JWT because the payload is fixed and the
verify-side is the same process that signed it.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time

_TOKEN_TTL_SECONDS = 300  # 5 minutes
_SECRET_ENV = 'PDF_RENDER_TOKEN_SECRET'


def _secret() -> bytes:
    secret = os.environ.get(_SECRET_ENV)
    if not secret:
        raise RuntimeError(
            f'{_SECRET_ENV} environment variable is required for PDF render tokens'
        )
    return secret.encode('utf-8')


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b'=').decode('ascii')


def _b64decode(s: str) -> bytes:
    pad = '=' * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def mint_token(run_id: str, *, ttl_seconds: int = _TOKEN_TTL_SECONDS) -> str:
    """Return a signed token good for ttl_seconds."""
    payload = {
        'run_id': run_id,
        'exp': int(time.time()) + ttl_seconds,
    }
    payload_bytes = json.dumps(payload, separators=(',', ':')).encode('utf-8')
    sig = hmac.new(_secret(), payload_bytes, hashlib.sha256).digest()
    return f'{_b64encode(payload_bytes)}.{_b64encode(sig)}'


def verify_token(token: str, expected_run_id: str) -> bool:
    """Return True iff token is valid AND matches expected_run_id AND not expired."""
    try:
        payload_b64, sig_b64 = token.split('.', 1)
        payload_bytes = _b64decode(payload_b64)
        sig = _b64decode(sig_b64)
    except (ValueError, base64.binascii.Error):
        return False

    expected_sig = hmac.new(_secret(), payload_bytes, hashlib.sha256).digest()
    if not hmac.compare_digest(sig, expected_sig):
        return False

    try:
        payload = json.loads(payload_bytes.decode('utf-8'))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return False

    if payload.get('run_id') != expected_run_id:
        return False
    exp = payload.get('exp')
    if not isinstance(exp, int) or exp < int(time.time()):
        return False
    return True
