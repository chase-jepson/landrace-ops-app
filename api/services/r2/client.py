"""Minimal Cloudflare R2 client built on httpx + manual S3v4 signing.

Phase 36 D5 (P5.4 carry-over): the Python API previously had no S3/R2
helper. We skip boto3 (~15 MB of transitive deps for two operations) and
instead implement the two operations the geojson nightly upload needs:
``put_object`` + ``get_object``.

S3 SigV4 is well-documented; this implementation follows the AWS
canonical algorithm:
  https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html

Cloudflare R2 accepts standard S3 SigV4 with ``service='s3'`` and
``region='auto'`` (our env's ``R2_S3_ENDPOINT`` already encodes the
account-scoped host).

Required env vars:
  - R2_ACCOUNT_ID        (your Cloudflare account ID)
  - R2_ACCESS_KEY_ID
  - R2_SECRET_ACCESS_KEY
  - R2_BUCKET_NAME       (default bucket for rehosted images)

Optional env vars:
  - R2_GEOJSON_BUCKET    (default = R2_BUCKET_NAME — recommended split
    so the geojson surface has its own lifecycle policy)
"""
from __future__ import annotations

import datetime as _dt
import hashlib
import hmac
import logging
import os
from typing import Any
from urllib.parse import quote

import httpx

log = logging.getLogger('phase36.r2')

# SigV4 constants — Cloudflare R2 mimics S3 with region 'auto'.
_SERVICE = 's3'
_REGION = 'auto'
_ALGORITHM = 'AWS4-HMAC-SHA256'
_SIGNED_HEADERS_PUT = (
    'content-encoding;host;x-amz-content-sha256;x-amz-date'
)
_SIGNED_HEADERS_PUT_NO_ENCODING = 'host;x-amz-content-sha256;x-amz-date'
_SIGNED_HEADERS_GET = 'host;x-amz-content-sha256;x-amz-date'


def _required_env(name: str) -> str:
    val = os.environ.get(name)
    if not val:
        raise RuntimeError(
            f'{name} is not set. R2 client cannot operate without it. '
            "Run `source .env.local.sh` (dev) or set the secret on Railway "
            '(prod).'
        )
    return val


def _account_id() -> str:
    return _required_env('R2_ACCOUNT_ID')


def _access_key_id() -> str:
    return _required_env('R2_ACCESS_KEY_ID')


def _secret_access_key() -> str:
    return _required_env('R2_SECRET_ACCESS_KEY')


def geojson_bucket() -> str:
    """Bucket for the geojson nightly upload.

    Defaults to ``R2_BUCKET_NAME`` (the rehosted-images bucket) so a fresh
    deploy works without provisioning a second bucket. Override with
    ``R2_GEOJSON_BUCKET`` once a dedicated bucket exists so geojson
    lifecycle (short retention, public read) can diverge from the image
    bucket (long retention, mixed access).
    """
    return os.environ.get('R2_GEOJSON_BUCKET') or _required_env('R2_BUCKET_NAME')


def _endpoint_host() -> str:
    """Account-scoped R2 host, no scheme. e.g. ``<acct>.r2.cloudflarestorage.com``."""
    return f'{_account_id()}.r2.cloudflarestorage.com'


def _sha256_hex(body: bytes) -> str:
    return hashlib.sha256(body).hexdigest()


def _sign(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode('utf-8'), hashlib.sha256).digest()


def _signing_key(secret: str, date_stamp: str) -> bytes:
    k_date = _sign(('AWS4' + secret).encode('utf-8'), date_stamp)
    k_region = _sign(k_date, _REGION)
    k_service = _sign(k_region, _SERVICE)
    return _sign(k_service, 'aws4_request')


def _now_utc() -> _dt.datetime:
    # Wrapped so tests can monkeypatch — and also avoids ``datetime.utcnow()``
    # which is deprecated in 3.12.
    return _dt.datetime.now(_dt.timezone.utc)


def _build_canonical_path(key: str) -> str:
    # S3 canonical URI: each path segment URL-encoded but '/' kept literal.
    segments = [quote(s, safe='') for s in key.split('/')]
    return '/' + '/'.join(segments)


def _build_signed_request(
    method: str,
    bucket: str,
    key: str,
    body: bytes,
    extra_headers: dict[str, str] | None = None,
) -> tuple[str, dict[str, str]]:
    """Compute the SigV4 Authorization header for an R2 request.

    Returns ``(url, headers)``. Caller passes them straight to httpx.
    """
    now = _now_utc()
    amz_date = now.strftime('%Y%m%dT%H%M%SZ')
    date_stamp = now.strftime('%Y%m%d')

    host = _endpoint_host()
    canonical_uri = _build_canonical_path(f'{bucket}/{key}')
    canonical_querystring = ''
    payload_hash = _sha256_hex(body)

    base_headers: dict[str, str] = {
        'host': host,
        'x-amz-content-sha256': payload_hash,
        'x-amz-date': amz_date,
    }
    if extra_headers:
        for k, v in extra_headers.items():
            base_headers[k.lower()] = v

    # Canonical headers MUST be sorted by header name.
    sorted_header_names = sorted(base_headers.keys())
    canonical_headers = ''.join(
        f'{name}:{base_headers[name].strip()}\n' for name in sorted_header_names
    )
    signed_headers = ';'.join(sorted_header_names)

    canonical_request = '\n'.join([
        method,
        canonical_uri,
        canonical_querystring,
        canonical_headers,
        signed_headers,
        payload_hash,
    ])

    credential_scope = f'{date_stamp}/{_REGION}/{_SERVICE}/aws4_request'
    string_to_sign = '\n'.join([
        _ALGORITHM,
        amz_date,
        credential_scope,
        _sha256_hex(canonical_request.encode('utf-8')),
    ])

    signing_key = _signing_key(_secret_access_key(), date_stamp)
    signature = hmac.new(
        signing_key, string_to_sign.encode('utf-8'), hashlib.sha256
    ).hexdigest()

    authorization = (
        f'{_ALGORITHM} Credential={_access_key_id()}/{credential_scope}, '
        f'SignedHeaders={signed_headers}, Signature={signature}'
    )

    final_headers: dict[str, str] = dict(base_headers)
    final_headers['Authorization'] = authorization
    url = f'https://{host}{canonical_uri}'
    return url, final_headers


async def put_object(
    key: str,
    body: bytes,
    content_type: str,
    content_encoding: str | None = None,
    content_disposition: str | None = None,
    bucket: str | None = None,
    *,
    client: httpx.AsyncClient | None = None,
) -> None:
    """Upload ``body`` to R2 under ``key``.

    Raises ``httpx.HTTPStatusError`` on any non-2xx response. Caller is
    responsible for catching + logging — we surface the failure rather
    than swallow it (per global error-handling policy).

    ``content_disposition``: when set (e.g. ``attachment; filename="x.pdf"``),
    R2 returns it on subsequent GETs so browsers download the file
    instead of opening it inline. The cross-origin <a download> attribute
    is otherwise ignored unless the server hints attachment.

    ``client`` is injected only by tests; production callers leave it as
    ``None`` and we instantiate a short-lived AsyncClient.
    """
    target_bucket = bucket or geojson_bucket()
    extra: dict[str, str] = {'content-type': content_type}
    if content_encoding:
        extra['content-encoding'] = content_encoding
    if content_disposition:
        extra['content-disposition'] = content_disposition

    url, headers = _build_signed_request(
        method='PUT',
        bucket=target_bucket,
        key=key,
        body=body,
        extra_headers=extra,
    )

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(timeout=30.0)
    try:
        resp = await client.put(url, content=body, headers=headers)
        resp.raise_for_status()
    finally:
        if owns_client:
            await client.aclose()


async def get_object(
    key: str,
    bucket: str | None = None,
    *,
    client: httpx.AsyncClient | None = None,
) -> bytes | None:
    """Fetch ``key`` from R2. Returns ``None`` on 404.

    Any other non-2xx is logged and ``None`` is returned so the caller
    can fall back to its slow path. We do NOT raise on auth/network
    errors here because the geojson endpoint must always serve traffic
    even if R2 is degraded — fail open to the in-process cache.
    """
    target_bucket = bucket or geojson_bucket()
    url, headers = _build_signed_request(
        method='GET',
        bucket=target_bucket,
        key=key,
        body=b'',
    )

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(timeout=10.0)
    try:
        try:
            resp = await client.get(url, headers=headers)
        except httpx.HTTPError as exc:
            log.warning('r2.get_object: network error key=%s err=%s', key, exc)
            return None
        if resp.status_code == 404:
            return None
        if resp.status_code >= 400:
            log.warning(
                'r2.get_object: non-2xx key=%s status=%d body=%r',
                key, resp.status_code, resp.content[:200],
            )
            return None
        return resp.content
    finally:
        if owns_client:
            await client.aclose()


# Public surface — kept intentionally tiny.
__all__ = [
    'geojson_bucket',
    'get_object',
    'put_object',
]


# ---------------------------------------------------------------------------
# Test-only helpers
# ---------------------------------------------------------------------------

def _build_signed_request_for_test(
    method: str,
    bucket: str,
    key: str,
    body: bytes,
    extra_headers: dict[str, str] | None,
    now: _dt.datetime,
) -> tuple[str, dict[str, str]]:
    """Deterministic version of ``_build_signed_request`` for unit tests.

    Tests pass a fixed ``now`` so the signature is reproducible. Not part
    of the public ``__all__``.
    """
    original_now: Any = globals()['_now_utc']
    try:
        globals()['_now_utc'] = lambda: now
        return _build_signed_request(method, bucket, key, body, extra_headers)
    finally:
        globals()['_now_utc'] = original_now
