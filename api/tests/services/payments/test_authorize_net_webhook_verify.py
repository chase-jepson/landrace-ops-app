"""HMAC-SHA512 verification + event parsing for Authorize.net webhooks."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
from pathlib import Path

import pytest

# Module-level env priming. The processor reads ANET_SIGNATURE_KEY at call
# time (not import time), but having it set means the test doesn't have to
# fight a missing-env fast-fail in the rare path where the processor caches.
SIG_KEY = '0' * 64  # 64-byte hex, the format Authorize.net uses
os.environ['ANET_API_LOGIN_ID'] = 'fake_login'
os.environ['ANET_TRANSACTION_KEY'] = 'fake_txn_key'
os.environ['ANET_SIGNATURE_KEY'] = SIG_KEY

from api.services.payments.authorize_net import AuthorizeNetProcessor
from api.services.payments.processor import WebhookVerificationError

FIXTURES = Path(__file__).parent / 'fixtures'


def _load(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def _sig(body: bytes, key: str = SIG_KEY) -> str:
    digest = hmac.new(key.encode(), body, hashlib.sha512).hexdigest()
    return f'sha512={digest}'


@pytest.mark.asyncio
async def test_valid_capture_signature_returns_event():
    proc = AuthorizeNetProcessor()
    body = _load('anet_capture_webhook.json')
    event = await proc.verify_webhook(raw_body=body, signature_header=_sig(body))
    assert event.processor == 'authorize_net'
    assert event.external_event_id == '00000000-0000-0000-0000-000000000001'
    assert event.event_type == 'payment.captured'
    assert event.external_session_id == 'fake_session_token_abc'
    assert event.external_payment_id == '60000000001'
    assert event.amount_cents == 1000
    assert event.card_last4 == '1111'


@pytest.mark.asyncio
async def test_tampered_body_raises():
    proc = AuthorizeNetProcessor()
    body = _load('anet_capture_webhook.json')
    correct_sig = _sig(body)
    tampered = body.replace(b'10.00', b'99.99')
    with pytest.raises(WebhookVerificationError) as exc:
        await proc.verify_webhook(raw_body=tampered, signature_header=correct_sig)
    assert 'signature mismatch' in str(exc.value).lower()


@pytest.mark.asyncio
async def test_wrong_signing_key_raises():
    proc = AuthorizeNetProcessor()
    body = _load('anet_capture_webhook.json')
    bad_sig = _sig(body, key='1' * 64)
    with pytest.raises(WebhookVerificationError):
        await proc.verify_webhook(raw_body=body, signature_header=bad_sig)


@pytest.mark.asyncio
async def test_malformed_signature_header_raises():
    proc = AuthorizeNetProcessor()
    body = _load('anet_capture_webhook.json')
    with pytest.raises(WebhookVerificationError):
        await proc.verify_webhook(raw_body=body, signature_header='not-a-real-sig')


@pytest.mark.asyncio
async def test_missing_signature_header_raises():
    proc = AuthorizeNetProcessor()
    body = _load('anet_capture_webhook.json')
    with pytest.raises(WebhookVerificationError):
        await proc.verify_webhook(raw_body=body, signature_header='')


@pytest.mark.asyncio
async def test_unsupported_event_type_raises():
    """Authorize.net delivers many event types we don't subscribe to;
    raise WebhookVerificationError so the route returns 4xx and Authorize.net
    stops retrying. Don't write to the dedup table."""
    proc = AuthorizeNetProcessor()
    body = json.dumps({
        'notificationId': 'unk-1',
        'eventType': 'net.authorize.customer.created',
        'payload': {},
    }).encode()
    with pytest.raises(WebhookVerificationError) as exc:
        await proc.verify_webhook(raw_body=body, signature_header=_sig(body))
    assert 'unsupported' in str(exc.value).lower()


@pytest.mark.asyncio
async def test_refund_event_maps_correctly():
    proc = AuthorizeNetProcessor()
    body = _load('anet_refund_webhook.json')
    event = await proc.verify_webhook(raw_body=body, signature_header=_sig(body))
    assert event.event_type == 'payment.refunded'
    assert event.external_payment_id == '60000000002'


@pytest.mark.asyncio
async def test_void_event_maps_to_refunded():
    """Void of an unsettled transaction = refund of unsettled. We collapse
    to the same normalized type so handler.py doesn't branch."""
    proc = AuthorizeNetProcessor()
    body = _load('anet_void_webhook.json')
    event = await proc.verify_webhook(raw_body=body, signature_header=_sig(body))
    assert event.event_type == 'payment.refunded'


@pytest.mark.asyncio
async def test_decline_event_maps_to_failed():
    proc = AuthorizeNetProcessor()
    body = _load('anet_decline_webhook.json')
    event = await proc.verify_webhook(raw_body=body, signature_header=_sig(body))
    assert event.event_type == 'payment.failed'


@pytest.mark.asyncio
async def test_valid_sig_over_malformed_json_raises():
    """Body parses cleanly through HMAC compare_digest but isn't valid JSON.
    The signature check passes (we only sign bytes), then json.loads raises,
    which we surface as WebhookVerificationError to fail closed."""
    proc = AuthorizeNetProcessor()
    body = b'not-json'
    with pytest.raises(WebhookVerificationError):
        await proc.verify_webhook(raw_body=body, signature_header=_sig(body))


@pytest.mark.asyncio
async def test_missing_notification_id_raises():
    """Authorize.net always sends notificationId. If absent, treat as
    malformed: don't fall back to empty string (which would poison the
    dedup table PK)."""
    proc = AuthorizeNetProcessor()
    body = json.dumps({
        'eventType': 'net.authorize.payment.authcapture.created',
        'payload': {'authAmount': 5.00, 'id': '60000000999'},
    }).encode()
    with pytest.raises(WebhookVerificationError) as exc:
        await proc.verify_webhook(raw_body=body, signature_header=_sig(body))
    assert 'notificationid' in str(exc.value).lower()


@pytest.mark.asyncio
async def test_zero_amount_preserved_as_zero():
    """authAmount=0 is a valid $0 auth (card validation flow). Don't
    collapse to None — None means 'key missing', 0 means '$0'."""
    proc = AuthorizeNetProcessor()
    body = json.dumps({
        'notificationId': 'zero-amt-1',
        'eventType': 'net.authorize.payment.authcapture.created',
        'payload': {'authAmount': 0.00, 'id': '60000000888', 'merchantReferenceId': 'ref'},
    }).encode()
    event = await proc.verify_webhook(raw_body=body, signature_header=_sig(body))
    assert event.amount_cents == 0
