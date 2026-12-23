"""Tests for api.services.email.resend_client — Resend transactional email client.

Zero live network: httpx.AsyncClient.post is patched via AsyncMock. Covers the
eight behaviours spec'd in Plan 32-09 Task 1:

  1. Happy path returns Resend message id.
  2. Authorization: Bearer <key> header is sent.
  3. JSON body shape is {from, to, subject, html, text}.
  4. 4xx response raises EmailSendError carrying the Resend ``message`` field.
  5. 429 → retry-once-with-1s-backoff → 200 returns id.
  6. 429 → 429 raises EmailSendError containing 'rate_limit'.
  7. Transport error raises EmailSendError wrapping httpx.ConnectError.
  8. No ``from_email`` kwarg → falls back to ``$RESEND_FROM_EMAIL`` env var.
"""
from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from api.services.email.resend_client import (
    RESEND_URL,
    EmailSendError,
    ResendClient,
)


def _mock_response(status_code: int, json_payload: dict | None = None, text: str = ''):
    """Build a MagicMock standing in for an httpx.Response."""
    response = MagicMock()
    response.status_code = status_code
    if json_payload is None:
        response.json = MagicMock(side_effect=ValueError('not json'))
        response.text = text
    else:
        response.json = MagicMock(return_value=json_payload)
        response.text = text
    return response


def _mock_client(*responses):
    """Build a MagicMock AsyncClient whose .post returns/raises the given sequence."""
    client = MagicMock()
    client.aclose = AsyncMock()
    side_effects = []
    for r in responses:
        if isinstance(r, BaseException):
            side_effects.append(r)
        else:
            side_effects.append(r)
    client.post = AsyncMock(side_effect=side_effects)
    return client


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv('RESEND_API_KEY', 'test_key')
    monkeypatch.setenv('RESEND_FROM_EMAIL', 'compare@landraceops.com')


async def test_happy_path_returns_message_id():
    client = _mock_client(_mock_response(200, {'id': 'e_abc'}))
    async with ResendClient(client=client) as rc:
        result = await rc.send(
            to=['a@b.com'],
            subject='x',
            html='<p>x</p>',
            text='x',
        )
    assert result == 'e_abc'


async def test_auth_header_is_bearer_token():
    client = _mock_client(_mock_response(200, {'id': 'e_abc'}))
    async with ResendClient(client=client) as rc:
        await rc.send(to=['a@b.com'], subject='x', html='<p>x</p>', text='x')
    assert client.post.await_count == 1
    call = client.post.await_args
    headers = call.kwargs.get('headers') or {}
    assert headers.get('Authorization') == 'Bearer test_key'
    assert headers.get('Content-Type') == 'application/json'


async def test_body_shape_includes_required_keys():
    client = _mock_client(_mock_response(200, {'id': 'e_abc'}))
    async with ResendClient(client=client) as rc:
        await rc.send(
            to=['a@b.com'],
            subject='hello',
            html='<p>hi</p>',
            text='hi',
            from_email='compare@landraceops.com',
        )
    call = client.post.await_args
    # URL is positional.
    assert call.args[0] == RESEND_URL
    body = call.kwargs.get('json') or {}
    assert set(body.keys()) >= {'from', 'to', 'subject', 'html', 'text'}
    assert body['from'] == 'compare@landraceops.com'
    assert body['to'] == ['a@b.com']
    assert body['subject'] == 'hello'
    assert body['html'] == '<p>hi</p>'
    assert body['text'] == 'hi'


async def test_4xx_raises_email_send_error_with_resend_message():
    client = _mock_client(
        _mock_response(400, {'message': 'invalid_from', 'name': 'validation_error'}),
    )
    async with ResendClient(client=client) as rc:
        with pytest.raises(EmailSendError) as excinfo:
            await rc.send(to=['a@b.com'], subject='x', html='<p>x</p>', text='x')
    assert 'invalid_from' in str(excinfo.value)


async def test_429_retries_once_then_succeeds(mocker):
    # First call 429, second call 200. asyncio.sleep is patched so the test
    # doesn't spend a wall-clock second.
    sleep_mock = mocker.patch(
        'api.services.email.resend_client.asyncio.sleep', new_callable=AsyncMock,
    )
    client = _mock_client(
        _mock_response(429, {'message': 'rate_limit_exceeded'}),
        _mock_response(200, {'id': 'e_xyz'}),
    )
    async with ResendClient(client=client) as rc:
        result = await rc.send(to=['a@b.com'], subject='x', html='<p>x</p>', text='x')
    assert result == 'e_xyz'
    assert client.post.await_count == 2
    # Exactly one backoff sleep of ~1s between the two attempts.
    assert sleep_mock.await_count == 1
    assert sleep_mock.await_args.args[0] == pytest.approx(1.0)


async def test_429_exhausted_raises_rate_limit_error(mocker):
    mocker.patch(
        'api.services.email.resend_client.asyncio.sleep', new_callable=AsyncMock,
    )
    client = _mock_client(
        _mock_response(429, {'message': 'rate_limit_exceeded'}),
        _mock_response(429, {'message': 'rate_limit_exceeded'}),
    )
    async with ResendClient(client=client) as rc:
        with pytest.raises(EmailSendError) as excinfo:
            await rc.send(to=['a@b.com'], subject='x', html='<p>x</p>', text='x')
    assert 'rate_limit' in str(excinfo.value).lower()
    assert client.post.await_count == 2


async def test_network_error_wraps_httpx_error():
    client = _mock_client(httpx.ConnectError('boom'))
    async with ResendClient(client=client) as rc:
        with pytest.raises(EmailSendError) as excinfo:
            await rc.send(to=['a@b.com'], subject='x', html='<p>x</p>', text='x')
    # Original cause preserved via `raise ... from e`.
    assert isinstance(excinfo.value.__cause__, httpx.ConnectError)
    assert 'boom' in str(excinfo.value)


async def test_default_from_email_reads_env_var():
    client = _mock_client(_mock_response(200, {'id': 'e_abc'}))
    async with ResendClient(client=client) as rc:
        # Note: no from_email kwarg — should fall back to RESEND_FROM_EMAIL.
        await rc.send(to=['a@b.com'], subject='x', html='<p>x</p>', text='x')
    body = client.post.await_args.kwargs.get('json') or {}
    assert body['from'] == 'compare@landraceops.com'
