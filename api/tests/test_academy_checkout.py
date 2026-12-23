"""Phase 3.3 (test-coverage fix-pass): cover the academy_checkout router.

Per the test-coverage report C-1, the entire money-flow router has 39%
coverage. Tests below exercise both branches (individual + org), the
validation surface, and the persisted payments row shape. Idempotency is
NOT tested at the checkout-create step because the router intentionally
does not implement it (Phase 36 deviation: webhook handler is the
idempotency boundary, see test_payments/test_webhook.py for that gate).
"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any
from unittest.mock import AsyncMock

import pytest

os.environ.setdefault('ANET_API_LOGIN_ID', 'fake')
os.environ.setdefault('ANET_TRANSACTION_KEY', 'fake')
os.environ.setdefault('ANET_SIGNATURE_KEY', '0' * 64)

from fastapi.testclient import TestClient

from api.main import app
from api.tests.services.payments.fakes import FakeProcessor
from api.tests.test_compare_routes._helpers import auth_headers, TEST_USER_ID


class FakeConn:
    def __init__(self) -> None:
        self.executes: list[tuple[str, tuple]] = []
        self.fetchrow_returns: list[Any] = []

    async def execute(self, sql: str, *args: Any) -> str:
        self.executes.append((sql, args))
        return 'INSERT 0 1'

    @asynccontextmanager
    async def transaction(self):
        yield self

    async def fetchrow(self, sql: str, *args: Any) -> Any:
        self.executes.append((sql, args))
        if self.fetchrow_returns:
            return self.fetchrow_returns.pop(0)
        return None


class FakePool:
    def __init__(self, conn: FakeConn) -> None:
        self._conn = conn

    def acquire(self):
        outer = self

        class _Ctx:
            async def __aenter__(self):
                return outer._conn

            async def __aexit__(self, *_):
                pass

        return _Ctx()


@pytest.fixture
def fake_proc():
    return FakeProcessor()


@pytest.fixture
def fake_conn():
    return FakeConn()


@pytest.fixture
def client(monkeypatch, fake_proc, fake_conn):
    """Override the academy_checkout router's processor + pool."""
    from api.services.payments import factory as payments_factory
    from api import db as api_db

    fake_pool = FakePool(fake_conn)
    monkeypatch.setattr(payments_factory, 'get_processor', lambda: fake_proc)
    # Also override the symbol the academy_checkout router imported.
    from api.routers import academy_checkout
    monkeypatch.setattr(academy_checkout, 'get_processor', lambda: fake_proc)
    monkeypatch.setattr(academy_checkout, 'is_feature_enabled', AsyncMock(return_value=True))
    app.dependency_overrides[api_db.get_pool] = lambda: fake_pool
    yield TestClient(app)
    app.dependency_overrides.pop(api_db.get_pool, None)


# --- Individual course branch --------------------------------------------


def test_individual_checkout_happy_path_returns_url_and_persists_payment(
    client, fake_proc, fake_conn,
):
    fake_conn.fetchrow_returns.append({'id': 'course-uuid-1'})

    r = client.post(
        '/api/academy/checkout',
        json={'course_slug': 'role-front-of-house'},
        headers=auth_headers(),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['checkout_url'] == 'https://fake/checkout'

    # Processor was called with the role-front-of-house tier price.
    assert len(fake_proc.calls.create_checkout_session) == 1
    call = fake_proc.calls.create_checkout_session[0]
    assert call['amount_cents'] == 4900
    assert call['metadata']['sku_kind'] == 'individual'
    assert call['metadata']['course_slug'] == 'role-front-of-house'
    assert call['metadata']['course_id'] == 'course-uuid-1'

    # The payments row was persisted with the right shape.
    insert_payments = [
        e for e in fake_conn.executes if 'INSERT INTO payments' in e[0]
    ]
    assert len(insert_payments) == 1
    args = insert_payments[0][1]
    # user_id, course_id, processor, external_session_id, amount_cents
    assert args[0] == TEST_USER_ID
    assert args[1] == 'course-uuid-1'
    assert args[2] == 'authorize_net'
    assert args[3] == 'fake_token'
    assert args[4] == 4900


def test_individual_checkout_management_charges_7900(client, fake_proc, fake_conn):
    fake_conn.fetchrow_returns.append({'id': 'course-uuid-mgmt'})
    r = client.post(
        '/api/academy/checkout',
        json={'course_slug': 'role-management'},
        headers=auth_headers(),
    )
    assert r.status_code == 200
    assert fake_proc.calls.create_checkout_session[0]['amount_cents'] == 7900


def test_individual_checkout_unknown_slug_returns_400(client, fake_proc, fake_conn):
    r = client.post(
        '/api/academy/checkout',
        json={'course_slug': 'role-doesnt-exist'},
        headers=auth_headers(),
    )
    assert r.status_code == 400
    assert r.json()['detail']['error'] == 'unknown_course_slug'
    assert len(fake_proc.calls.create_checkout_session) == 0


def test_individual_checkout_core_cannabis_rejected_as_free(
    client, fake_proc, fake_conn,
):
    r = client.post(
        '/api/academy/checkout',
        json={'course_slug': 'core-cannabis'},
        headers=auth_headers(),
    )
    assert r.status_code == 400
    assert r.json()['detail']['error'] == 'core_cannabis_is_free'


def test_individual_checkout_course_id_lookup_miss_returns_400(
    client, fake_proc, fake_conn,
):
    """Slug is in the price map but courses table has no row."""
    # Don't stage a fetchrow result — fetchrow returns None.
    r = client.post(
        '/api/academy/checkout',
        json={'course_slug': 'role-front-of-house'},
        headers=auth_headers(),
    )
    assert r.status_code == 400
    assert r.json()['detail']['error'] == 'unknown_course_slug'


# --- Organization branch --------------------------------------------------


def test_org_checkout_single_store_returns_url(client, fake_proc, fake_conn):
    fake_conn.fetchrow_returns = [None, {'id': 'org-1'}]
    r = client.post(
        '/api/academy/checkout',
        json={
            'plan_tier': 'single-store',
            'org_name': 'Acme',
            'org_domains': ['acme.com'],
        },
        headers=auth_headers(),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['checkout_url'] == 'https://fake/checkout'
    call = fake_proc.calls.create_checkout_session[0]
    assert call['amount_cents'] == 49900
    assert call['metadata']['sku_kind'] == 'org'
    assert call['metadata']['plan_tier'] == 'single-store'
    assert call['metadata']['org_name'] == 'Acme'
    assert call['metadata']['org_domains'] == 'acme.com'

    # A new organization is created without a plan, then the pending payment.
    [(_, args)] = [e for e in fake_conn.executes if 'INSERT INTO payments' in e[0]]
    assert args[1:] == ('org-1', 'authorize_net', 'fake_token', 49900, 'single-store')


def test_org_checkout_multi_store_charges_149900(client, fake_proc, fake_conn):
    fake_conn.fetchrow_returns = [{'org_id': 'org-1'}]
    r = client.post(
        '/api/academy/checkout',
        json={
            'plan_tier': 'multi-store',
            'org_name': 'Acme Group',
            'org_domains': ['acme.com'],
        },
        headers=auth_headers(),
    )
    assert r.status_code == 200
    assert fake_proc.calls.create_checkout_session[0]['amount_cents'] == 149900


def test_org_checkout_missing_name_returns_400(client, fake_proc, fake_conn):
    r = client.post(
        '/api/academy/checkout',
        json={'plan_tier': 'single-store', 'org_domains': ['acme.com']},
        headers=auth_headers(),
    )
    assert r.status_code == 400
    assert r.json()['detail']['error'] == 'org_name_and_domains_required'


def test_org_checkout_invalid_domain_rejected_by_pydantic(client, fake_proc, fake_conn):
    """org_domains validator: '@' in entry → ValueError → 422."""
    r = client.post(
        '/api/academy/checkout',
        json={
            'plan_tier': 'single-store',
            'org_name': 'Acme',
            'org_domains': ['acme@evil'],
        },
        headers=auth_headers(),
    )
    assert r.status_code == 422


def test_org_checkout_too_many_domains_rejected(client, fake_proc, fake_conn):
    r = client.post(
        '/api/academy/checkout',
        json={
            'plan_tier': 'single-store',
            'org_name': 'Acme',
            'org_domains': ['a.com', 'b.com', 'c.com', 'd.com'],
        },
        headers=auth_headers(),
    )
    assert r.status_code == 422


def test_neither_branch_returns_missing_branch_error(client):
    r = client.post(
        '/api/academy/checkout',
        json={},
        headers=auth_headers(),
    )
    assert r.status_code == 400
    assert r.json()['detail']['error'] == 'missing_course_slug_or_plan_tier'


def test_unauthenticated_returns_401(client):
    r = client.post(
        '/api/academy/checkout',
        json={'course_slug': 'role-front-of-house'},
    )
    assert r.status_code == 401
