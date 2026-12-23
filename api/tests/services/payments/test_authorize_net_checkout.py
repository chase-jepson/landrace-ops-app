"""create_checkout_session against the Accept Hosted endpoint."""
from __future__ import annotations

import json
import os
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

os.environ['ANET_API_LOGIN_ID'] = 'fake_login'
os.environ['ANET_TRANSACTION_KEY'] = 'fake_txn_key'
os.environ['ANET_SIGNATURE_KEY'] = '0' * 64
os.environ['ANET_API_URL'] = 'https://test.example/anet'
os.environ['ANET_HOSTED_FORM_URL'] = 'https://test.example/hosted'

from api.services.payments.authorize_net import AuthorizeNetProcessor

FIXTURES = Path(__file__).parent / 'fixtures'


def _mock_httpx_response(json_body: dict, status_code: int = 200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json = MagicMock(return_value=json_body)
    resp.raise_for_status = MagicMock()
    return resp


@pytest.mark.asyncio
async def test_create_checkout_session_success(monkeypatch):
    body = json.loads((FIXTURES / 'anet_get_hosted_page_response.json').read_text())

    posted_payloads: list[dict] = []

    async def fake_post(self, url, json, **kwargs):
        posted_payloads.append({'url': url, 'json': json})
        return _mock_httpx_response(body)

    import httpx
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    proc = AuthorizeNetProcessor()
    session = await proc.create_checkout_session(
        amount_cents=1000,
        currency='USD',
        metadata={'run_id': 'run-1', 'user_id': 'user-1'},
        success_url='https://landraceops.com/success',
        cancel_url='https://landraceops.com/cancel',
    )

    # external_session_id is the round-trip key (refId), NOT the hosted-
    # form token. Authorize.net echoes refId as merchantReferenceId on
    # every webhook event; that's how handlers look up the payment row.
    assert session.external_session_id == posted_payloads[0]['json'][
        'getHostedPaymentPageRequest']['refId']
    # The token is embedded in checkout_url (single-use redirect bait;
    # not persisted on the payments row).
    assert 'FAKE_HOSTED_FORM_TOKEN_ABC123' in session.checkout_url
    assert session.checkout_url == (
        'https://test.example/hosted?token=FAKE_HOSTED_FORM_TOKEN_ABC123'
    )

    assert len(posted_payloads) == 1
    payload = posted_payloads[0]['json']
    # Top-level shape: { getHostedPaymentPageRequest: { merchantAuthentication, transactionRequest, hostedPaymentSettings } }
    assert 'getHostedPaymentPageRequest' in payload
    req = payload['getHostedPaymentPageRequest']
    assert req['merchantAuthentication'] == {
        'name': 'fake_login',
        'transactionKey': 'fake_txn_key',
    }
    assert req['transactionRequest']['transactionType'] == 'authCaptureTransaction'
    assert req['transactionRequest']['amount'] == '10.00'


@pytest.mark.asyncio
async def test_create_checkout_session_error_response(monkeypatch):
    body = json.loads((FIXTURES / 'anet_get_hosted_page_error.json').read_text())

    async def fake_post(self, url, json, **kwargs):
        return _mock_httpx_response(body)

    import httpx
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    proc = AuthorizeNetProcessor()
    with pytest.raises(RuntimeError) as exc:
        await proc.create_checkout_session(
            amount_cents=1000,
            currency='USD',
            metadata={'run_id': 'run-1'},
            success_url='https://landraceops.com/success',
            cancel_url='https://landraceops.com/cancel',
        )
    assert 'E00001' in str(exc.value)


@pytest.mark.asyncio
async def test_create_checkout_session_passes_return_options(monkeypatch):
    """hostedPaymentReturnOptions must include success/cancel URLs and
    the showReceipt=false flag (we render our own success page)."""
    body = json.loads((FIXTURES / 'anet_get_hosted_page_response.json').read_text())

    captured: dict = {}

    async def fake_post(self, url, json, **kwargs):
        captured.update(json)
        return _mock_httpx_response(body)

    import httpx
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    proc = AuthorizeNetProcessor()
    await proc.create_checkout_session(
        amount_cents=500,
        currency='USD',
        metadata={'run_id': 'run-1'},
        success_url='https://example.com/success',
        cancel_url='https://example.com/cancel',
    )

    settings = captured['getHostedPaymentPageRequest']['hostedPaymentSettings']['setting']
    # settings is a list of {settingName, settingValue} pairs
    by_name = {s['settingName']: s['settingValue'] for s in settings}
    return_opts = json.loads(by_name['hostedPaymentReturnOptions'])
    assert return_opts['url'] == 'https://example.com/success'
    assert return_opts['cancelUrl'] == 'https://example.com/cancel'
    assert return_opts['showReceipt'] is False


@pytest.mark.asyncio
async def test_each_session_for_the_same_run_has_its_own_reference(monkeypatch):
    body = json.loads((FIXTURES / 'anet_get_hosted_page_response.json').read_text())

    async def fake_post(self, url, json, **kwargs):
        return _mock_httpx_response(body)

    import httpx
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    run_id = '550e8400-e29b-41d4-a716-446655440000'
    references = [
        (await AuthorizeNetProcessor().create_checkout_session(
            amount_cents=1000,
            currency='USD',
            metadata={'run_id': run_id},
            success_url='https://example.com/s',
            cancel_url='https://example.com/c',
        )).external_session_id
        for _ in range(3)
    ]
    assert len(set(references)) == 3
    assert all(len(reference) == 20 for reference in references)
    assert not any(run_id.startswith(reference) for reference in references)
