"""refund() — picks void vs refund, maps error codes to stable strings."""
from __future__ import annotations

import json
import os
from pathlib import Path
from unittest.mock import MagicMock

import pytest

os.environ['ANET_API_LOGIN_ID'] = 'fake_login'
os.environ['ANET_TRANSACTION_KEY'] = 'fake_txn_key'
os.environ['ANET_SIGNATURE_KEY'] = '0' * 64
os.environ['ANET_API_URL'] = 'https://test.example/anet'

from api.services.payments.authorize_net import AuthorizeNetProcessor

FIXTURES = Path(__file__).parent / 'fixtures'


def _resp(json_body: dict, status_code: int = 200):
    r = MagicMock()
    r.status_code = status_code
    r.json = MagicMock(return_value=json_body)
    r.raise_for_status = MagicMock()
    return r


def _mock_post_sequence(responses: list[dict]):
    """Returns an async post() that pops responses in order."""
    queue = list(responses)
    posted: list[dict] = []

    async def fake_post(self, url, json, **kwargs):
        posted.append(json)
        if not queue:
            raise AssertionError('unexpected extra POST')
        return _resp(queue.pop(0))

    return fake_post, posted


@pytest.mark.asyncio
async def test_refund_unsettled_uses_voidTransaction(monkeypatch):
    txn_unsettled = json.loads((FIXTURES / 'anet_get_transaction_unsettled.json').read_text())
    void_ok = json.loads((FIXTURES / 'anet_void_response_ok.json').read_text())

    fake_post, posted = _mock_post_sequence([txn_unsettled, void_ok])
    import httpx
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    proc = AuthorizeNetProcessor()
    result = await proc.refund(
        external_payment_id='60000000001',
        amount_cents=1000,
        card_last4='1111',
        reason='admin_initiated',
    )
    assert result.success is True
    assert result.external_refund_id == '60000000099'
    # Two POSTs: getTransactionDetails then voidTransaction
    assert len(posted) == 2
    assert 'getTransactionDetailsRequest' in posted[0]
    assert 'createTransactionRequest' in posted[1]
    txn_req = posted[1]['createTransactionRequest']['transactionRequest']
    assert txn_req['transactionType'] == 'voidTransaction'
    assert txn_req['refTransId'] == '60000000001'


@pytest.mark.asyncio
async def test_refund_settled_uses_refundTransaction_with_last4(monkeypatch):
    txn_settled = json.loads((FIXTURES / 'anet_get_transaction_settled.json').read_text())
    refund_ok = json.loads((FIXTURES / 'anet_refund_response_ok.json').read_text())

    fake_post, posted = _mock_post_sequence([txn_settled, refund_ok])
    import httpx
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    proc = AuthorizeNetProcessor()
    result = await proc.refund(
        external_payment_id='60000000001',
        amount_cents=1000,
        card_last4='1111',
        reason='admin_initiated',
    )
    assert result.success is True
    assert result.external_refund_id == '60000000100'
    txn_req = posted[1]['createTransactionRequest']['transactionRequest']
    assert txn_req['transactionType'] == 'refundTransaction'
    assert txn_req['amount'] == '10.00'
    assert txn_req['payment']['creditCard']['cardNumber'] == '1111'
    assert txn_req['payment']['creditCard']['expirationDate'] == 'XXXX'
    assert txn_req['refTransId'] == '60000000001'


@pytest.mark.asyncio
async def test_refund_last4_mismatch_returns_structured_error(monkeypatch):
    txn_settled = json.loads((FIXTURES / 'anet_get_transaction_settled.json').read_text())
    refund_err = json.loads((FIXTURES / 'anet_refund_response_last4_mismatch.json').read_text())

    fake_post, _ = _mock_post_sequence([txn_settled, refund_err])
    import httpx
    monkeypatch.setattr(httpx.AsyncClient, 'post', fake_post)

    proc = AuthorizeNetProcessor()
    result = await proc.refund(
        external_payment_id='60000000001',
        amount_cents=1000,
        card_last4='9999',
        reason='admin_initiated',
    )
    assert result.success is False
    assert result.error_code == 'card_last4_mismatch'
    assert result.error_message  # non-empty
    assert result.external_refund_id is None
