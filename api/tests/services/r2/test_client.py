"""Phase 36 D5 — unit tests for the R2 SigV4 client.

We do NOT hit Cloudflare in tests. Two layers:
  1. ``test_signature_is_deterministic`` — locks the canonical signing
     output for a known input so any future refactor of the signing
     code is caught immediately.
  2. ``test_put_object_dispatches_signed_put`` /
     ``test_get_object_returns_none_on_404`` — mock httpx.AsyncClient and
     assert we PUT/GET against the right URL with an Authorization header.
"""
from __future__ import annotations

import datetime as _dt
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from api.services.r2 import client as r2


@pytest.fixture(autouse=True)
def _r2_env(monkeypatch):
    """Inject deterministic R2 credentials so signature output is stable."""
    monkeypatch.setenv('R2_ACCOUNT_ID', '00000000000000000000000000000000')
    monkeypatch.setenv('R2_ACCESS_KEY_ID', 'AKIAIOSFODNN7EXAMPLE')
    monkeypatch.setenv(
        'R2_SECRET_ACCESS_KEY',
        'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    )
    monkeypatch.setenv('R2_BUCKET_NAME', 'example-images')
    monkeypatch.delenv('R2_GEOJSON_BUCKET', raising=False)


def test_geojson_bucket_defaults_to_main():
    assert r2.geojson_bucket() == 'example-images'


def test_geojson_bucket_override(monkeypatch):
    monkeypatch.setenv('R2_GEOJSON_BUCKET', 'landraceops-geojson')
    assert r2.geojson_bucket() == 'landraceops-geojson'


def test_required_env_raises_with_helpful_message(monkeypatch):
    monkeypatch.delenv('R2_ACCOUNT_ID', raising=False)
    with pytest.raises(RuntimeError) as exc_info:
        r2._account_id()
    assert 'R2_ACCOUNT_ID' in str(exc_info.value)
    assert 'source .env.local.sh' in str(exc_info.value)


def test_signature_is_deterministic():
    """Locks the canonical SigV4 output for a known input.

    The signature value below is what AWS SigV4 produces for this exact
    request; computed once and asserted forever after. If the algorithm
    changes (header order, path encoding, payload hashing) this test
    fails loudly.
    """
    fixed_now = _dt.datetime(2026, 5, 2, 12, 0, 0, tzinfo=_dt.timezone.utc)
    body = b'hello world'
    url, headers = r2._build_signed_request_for_test(
        method='PUT',
        bucket='example-images',
        key='dispensaries/geojson/all.json.gz',
        body=body,
        extra_headers={
            'content-type': 'application/json',
            'content-encoding': 'gzip',
        },
        now=fixed_now,
    )

    expected_host = '00000000000000000000000000000000.r2.cloudflarestorage.com'
    assert url == (
        f'https://{expected_host}'
        '/example-images/dispensaries/geojson/all.json.gz'
    )
    assert headers['host'] == expected_host
    assert headers['x-amz-date'] == '20260502T120000Z'
    # SHA-256 of b'hello world'
    assert headers['x-amz-content-sha256'] == (
        'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9'
    )
    assert headers['content-type'] == 'application/json'
    assert headers['content-encoding'] == 'gzip'

    auth = headers['Authorization']
    assert auth.startswith('AWS4-HMAC-SHA256 ')
    assert (
        'Credential=AKIAIOSFODNN7EXAMPLE/20260502/auto/s3/aws4_request' in auth
    )
    # Signed headers must be lowercase, semicolon-joined, alphabetical.
    assert (
        'SignedHeaders=content-encoding;content-type;host;x-amz-content-sha256;x-amz-date'
        in auth
    )
    # The signature hex itself — locked.
    assert (
        'Signature=89d7521acc2b9f1e784a3ac65f49ae692468f1867d3468e2f652b09becb0c5e4'
        in auth
    )


def test_signature_changes_when_body_changes():
    """Different payload → different content-sha → different signature."""
    fixed_now = _dt.datetime(2026, 5, 2, 12, 0, 0, tzinfo=_dt.timezone.utc)
    _, h1 = r2._build_signed_request_for_test(
        method='PUT', bucket='b', key='k', body=b'one',
        extra_headers={'content-type': 'text/plain'}, now=fixed_now,
    )
    _, h2 = r2._build_signed_request_for_test(
        method='PUT', bucket='b', key='k', body=b'two',
        extra_headers={'content-type': 'text/plain'}, now=fixed_now,
    )
    assert h1['Authorization'] != h2['Authorization']
    assert h1['x-amz-content-sha256'] != h2['x-amz-content-sha256']


@pytest.mark.asyncio
async def test_put_object_dispatches_signed_put():
    """``put_object`` issues a PUT to the signed R2 URL with credentials."""
    mock_client = MagicMock(spec=httpx.AsyncClient)
    mock_response = MagicMock()
    mock_response.raise_for_status = MagicMock(return_value=None)
    mock_client.put = AsyncMock(return_value=mock_response)

    await r2.put_object(
        key='dispensaries/geojson/all.json.gz',
        body=b'{"type":"FeatureCollection","features":[]}',
        content_type='application/json',
        content_encoding='gzip',
        client=mock_client,
    )

    mock_client.put.assert_awaited_once()
    call = mock_client.put.await_args
    assert call.args[0].endswith('/example-images/dispensaries/geojson/all.json.gz')
    headers = call.kwargs['headers']
    assert headers['content-type'] == 'application/json'
    assert headers['content-encoding'] == 'gzip'
    assert headers['Authorization'].startswith('AWS4-HMAC-SHA256 ')


@pytest.mark.asyncio
async def test_get_object_returns_bytes_on_200():
    mock_client = MagicMock(spec=httpx.AsyncClient)
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.content = b'{"type":"FeatureCollection"}'
    mock_client.get = AsyncMock(return_value=mock_response)

    result = await r2.get_object(
        key='dispensaries/geojson/all.json.gz',
        client=mock_client,
    )
    assert result == b'{"type":"FeatureCollection"}'


@pytest.mark.asyncio
async def test_get_object_returns_none_on_404():
    mock_client = MagicMock(spec=httpx.AsyncClient)
    mock_response = MagicMock()
    mock_response.status_code = 404
    mock_response.content = b'<Error><Code>NoSuchKey</Code></Error>'
    mock_client.get = AsyncMock(return_value=mock_response)

    result = await r2.get_object(key='missing/key', client=mock_client)
    assert result is None


@pytest.mark.asyncio
async def test_get_object_returns_none_on_network_error():
    """Network errors fail open — caller falls back to slow path."""
    mock_client = MagicMock(spec=httpx.AsyncClient)
    mock_client.get = AsyncMock(
        side_effect=httpx.ConnectError('boom')
    )
    result = await r2.get_object(key='whatever', client=mock_client)
    assert result is None


@pytest.mark.asyncio
async def test_get_object_returns_none_on_5xx():
    mock_client = MagicMock(spec=httpx.AsyncClient)
    mock_response = MagicMock()
    mock_response.status_code = 503
    mock_response.content = b'<Error>Service Unavailable</Error>'
    mock_client.get = AsyncMock(return_value=mock_response)

    result = await r2.get_object(key='anything', client=mock_client)
    assert result is None
