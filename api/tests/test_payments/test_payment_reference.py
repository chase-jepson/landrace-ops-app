"""Checkout and webhook together: each payment has its own reference.

The routes and AuthorizeNetProcessor are real. Only Authorize.net's HTTP reply
and the database are fakes, and the fake database answers from stored rows.
"""
from __future__ import annotations

import hashlib
import hmac
import json
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi.testclient import TestClient

from api import db as api_db
from api.main import app
from api.routers import academy_checkout
from api.routers import payments as payments_router
from api.tests.test_compare_routes._helpers import auth_headers

SIGNATURE_KEY = '0' * 64
COURSE_ID = '550e8400-e29b-41d4-a716-446655440000'
ORG_ID = '650e8400-e29b-41d4-a716-446655440000'
BUYER_1 = '00000000-0000-4000-8000-000000000001'
BUYER_2 = '00000000-0000-4000-8000-000000000002'


class FakeDb:
    """Keeps payments, webhook events, and course access in memory."""

    def __init__(self) -> None:
        self.payments: list[dict] = []
        self.events: set[tuple[str, str]] = set()
        self.access: list[tuple[str, str]] = []
        self.plans: dict[str, str] = {}
        self.audit: list[dict] = []

    @asynccontextmanager
    async def acquire(self):
        yield self

    @asynccontextmanager
    async def transaction(self):
        yield self

    async def fetchrow(self, sql: str, *args):
        if 'FROM public.courses' in sql:
            return {'id': COURSE_ID}
        if 'organization_admins' in sql:
            return {'org_id': ORG_ID}
        assert 'external_session_id = $2' in sql, sql
        return next((p for p in self.payments if p['reference'] == args[1]), None)

    async def execute(self, sql: str, *args) -> str:
        if 'INSERT INTO payments' in sql:
            is_org = 'org_id' in sql
            self.payments.append({
                'id': f'payment-{len(self.payments) + 1}', 'user_id': args[0],
                'course_id': None if is_org else args[1], 'run_id': None,
                'org_id': args[1] if is_org else None,
                'org_plan_tier': args[5] if is_org else None,
                'reference': args[3], 'amount_cents': args[4], 'status': 'pending',
            })
        elif 'UPDATE organizations' in sql:
            self.plans[args[1]] = args[0]
        elif 'INSERT INTO payment_webhook_events' in sql:
            if args[:2] in self.events:
                return 'INSERT 0 0'
            self.events.add(args[:2])
        elif 'UPDATE payments' in sql:
            row = next(p for p in self.payments if p['id'] == args[2])
            row['status'] = 'paid'
        elif 'payment_event_audit' in sql:
            self.audit.append({'payment_id': args[0], 'event_type': args[2], **json.loads(args[3])})
        elif 'user_course_access' in sql:
            self.access.append((args[0], args[1]))
        return 'INSERT 0 1'


@pytest.fixture
def db(monkeypatch):
    fake = FakeDb()
    monkeypatch.setattr(payments_router, '_get_pool_dep', lambda: fake)
    monkeypatch.setattr(academy_checkout, 'is_feature_enabled', AsyncMock(return_value=True))
    app.dependency_overrides[api_db.get_pool] = lambda: fake
    yield fake
    app.dependency_overrides.pop(api_db.get_pool, None)


@pytest.fixture
def sent(monkeypatch):
    """Requests that went to Authorize.net."""
    monkeypatch.setenv('ANET_API_LOGIN_ID', 'fake')
    monkeypatch.setenv('ANET_TRANSACTION_KEY', 'fake')
    monkeypatch.setenv('ANET_SIGNATURE_KEY', SIGNATURE_KEY)
    requests: list[dict] = []

    async def post(self, url, json, **kwargs):
        requests.append(json['getHostedPaymentPageRequest'])
        reply = {'token': 'form-token', 'messages': {'resultCode': 'Ok'}}
        return httpx.Response(200, json=reply, request=httpx.Request('POST', url))

    monkeypatch.setattr(httpx.AsyncClient, 'post', post)
    return requests


def _buy(user_id: str) -> None:
    response = TestClient(app).post(
        '/api/academy/checkout',
        json={'course_slug': 'role-front-of-house'},
        headers=auth_headers(sub=user_id),
    )
    assert response.status_code == 200, response.text


def _webhook(reference: str, event_id: str, amount: float | None = 49.0) -> dict:
    body = json.dumps({
        'notificationId': event_id,
        'eventType': 'net.authorize.payment.authcapture.created',
        'payload': {
            'merchantReferenceId': reference, 'id': f'txn-{event_id}',
            **({} if amount is None else {'authAmount': amount}),
        },
    }).encode()
    signature = hmac.new(SIGNATURE_KEY.encode(), body, hashlib.sha512).hexdigest()
    response = TestClient(app).post(
        '/api/payments/authorize-net/webhook',
        content=body, headers={'X-ANET-Signature': f'sha512={signature}'},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_reference_goes_out_as_request_refid_and_is_saved(db, sent):
    _buy(BUYER_1)
    reference = db.payments[0]['reference']
    assert 0 < len(reference) <= 20
    # refId belongs to the request, right after the credentials. Authorize.net
    # checks the order, and transactionRequest has no refId field.
    assert list(sent[0])[:2] == ['merchantAuthentication', 'refId']
    assert sent[0]['refId'] == reference
    assert 'refId' not in sent[0]['transactionRequest']
    assert sent[0]['transactionRequest']['order']['invoiceNumber'] == reference


def test_second_buyer_of_a_course_gets_the_access_they_paid_for(db, sent):
    _buy(BUYER_1)
    _buy(BUYER_2)
    assert db.payments[0]['reference'] != db.payments[1]['reference']

    _webhook(db.payments[1]['reference'], 'event-1')

    assert [p['status'] for p in db.payments] == ['pending', 'paid']
    assert db.access == [(BUYER_2, COURSE_ID)]


def test_one_buyer_can_start_checkout_twice(db, sent):
    _buy(BUYER_1)
    _buy(BUYER_1)
    assert db.payments[0]['reference'] != db.payments[1]['reference']


def test_repeated_webhook_changes_nothing(db, sent):
    _buy(BUYER_1)
    reference = db.payments[0]['reference']
    assert _webhook(reference, 'event-1') == {'ok': True}
    assert _webhook(reference, 'event-1') == {'ok': True, 'duplicate': True}
    assert db.access == [(BUYER_1, COURSE_ID)]


def test_unknown_reference_changes_nothing_and_is_logged(db, sent, caplog):
    _buy(BUYER_1)
    _webhook('not-a-reference', 'event-1')
    assert db.payments[0]['status'] == 'pending'
    assert db.access == []
    assert 'webhook_payment_not_found' in caplog.text


@pytest.mark.parametrize('paid', [0.01, 48.99, 49.01, None])
def test_a_wrong_amount_gives_no_access_and_is_logged(db, sent, caplog, paid):
    _buy(BUYER_1)
    [payment] = db.payments
    assert payment['amount_cents'] == 4900

    assert _webhook(payment['reference'], 'event-1', amount=paid) == {'ok': True}

    assert payment['status'] == 'pending'
    assert db.access == []
    assert 'webhook_amount_mismatch' in caplog.text
    # The event stays on record, with the transaction that needs a refund.
    [entry] = db.audit
    assert entry['event_type'] == 'payment.amount_mismatch'
    assert entry['expected_cents'] == 4900
    assert entry['amount_cents'] == (None if paid is None else round(paid * 100))
    assert entry['external_payment_id'] == 'txn-event-1'


def test_a_wrong_amount_does_not_start_an_org_plan(db, sent):
    TestClient(app).post(
        '/api/academy/checkout',
        json={'plan_tier': 'multi-store', 'org_name': 'Acme', 'org_domains': ['acme.com']},
        headers=auth_headers(sub=BUYER_1),
    )
    _webhook(db.payments[0]['reference'], 'event-1', amount=0.01)
    assert db.payments[0]['status'] == 'pending'
    assert db.plans == {}


def test_org_payment_is_saved_before_the_buyer_sees_the_form(db, sent):
    response = TestClient(app).post(
        '/api/academy/checkout',
        json={'plan_tier': 'multi-store', 'org_name': 'Acme', 'org_domains': ['acme.com']},
        headers=auth_headers(sub=BUYER_1),
    )
    assert response.status_code == 200, response.text
    [payment] = db.payments
    assert (payment['org_id'], payment['status']) == (ORG_ID, 'pending')
    assert payment['reference'] == sent[0]['refId']
    assert db.plans == {}, 'the plan starts only after the payment'

    _webhook(payment['reference'], 'event-1', amount=1499.0)
    assert payment['status'] == 'paid'
    assert db.plans == {ORG_ID: 'multi-store'}


@pytest.mark.parametrize('body', [
    {'course_slug': 'role-front-of-house'},
    {'plan_tier': 'single-store', 'org_name': 'Acme', 'org_domains': ['acme.com']},
])
def test_academy_checkout_is_closed_while_payments_are_off(db, sent, monkeypatch, body):
    enabled = AsyncMock(return_value=False)
    monkeypatch.setattr(academy_checkout, 'is_feature_enabled', enabled)
    response = TestClient(app).post('/api/academy/checkout', json=body, headers=auth_headers())
    assert response.status_code == 503
    assert response.json()['detail']['code'] == 'payments_disabled'
    enabled.assert_awaited_once_with(db, 'payments_enabled')
    assert sent == []
    assert db.payments == []


def test_market_scan_checkout_is_closed_while_payments_are_off(db, sent, monkeypatch):
    monkeypatch.setattr(payments_router, 'is_feature_enabled', AsyncMock(return_value=False))
    response = TestClient(app).post(
        f'/api/compare/runs/{COURSE_ID}/checkout', headers=auth_headers(),
    )
    assert response.status_code == 503
    assert sent == []
