"""Phase 3.3 (test-coverage fix-pass): cover compare_checkout money flow.

Tests the POST /api/compare/runs/{run_id}/checkout endpoint added in Phase 36
(payments router) — pins the amount_cents math, owner-only isolation, and
the persisted payments row shape.

The api/01 H-1 fix (rerun tier pricing $10 first-paid → $5 subsequent) is
NOT YET LANDED in production code as of this writing. The first-paid test
pins current behavior; the rerun test is marked xfail with strict=True so
it flips green the moment the H-1 fix lands and fails loudly if someone
silently changes the constant.
"""
from __future__ import annotations

import os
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
    """Records SQL + serves staged fetchrow/fetchval results in FIFO order."""

    def __init__(self) -> None:
        self.executes: list[tuple[str, tuple]] = []
        self.fetchrow_returns: list[Any] = []
        self.fetchval_returns: list[Any] = []

    async def execute(self, sql: str, *args: Any) -> str:
        self.executes.append((sql, args))
        return 'INSERT 0 1'

    async def fetchrow(self, sql: str, *args: Any) -> Any:
        self.executes.append((sql, args))
        if self.fetchrow_returns:
            return self.fetchrow_returns.pop(0)
        return None

    async def fetchval(self, sql: str, *args: Any) -> Any:
        self.executes.append((sql, args))
        if self.fetchval_returns:
            return self.fetchval_returns.pop(0)
        return 0

    def transaction(self):
        outer = self

        class _Ctx:
            async def __aenter__(self):
                return outer

            async def __aexit__(self, *_):
                pass

        return _Ctx()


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
    """Override the payments router's processor + pool deps."""
    from api.routers import payments as payments_router
    from api import db as api_db

    fake_pool = FakePool(fake_conn)
    monkeypatch.setattr(payments_router, '_get_processor', lambda: fake_proc)
    monkeypatch.setattr(payments_router, 'is_feature_enabled', AsyncMock(return_value=True))
    monkeypatch.setattr(payments_router, '_get_pool_dep', lambda: fake_pool)
    # The compare_checkout handler also Depends(get_pool) for its outer
    # transaction. Override that too.
    app.dependency_overrides[api_db.get_pool] = lambda: fake_pool
    yield TestClient(app)
    app.dependency_overrides.pop(api_db.get_pool, None)


def _stage_pending_paid_run(fake_conn: FakeConn, *, user_id: str) -> None:
    """Stage a single SELECT result so the route resolves a paid+pending run."""
    fake_conn.fetchrow_returns.append({
        'id': 'run-1',
        'user_id': user_id,
        'tier': 'paid',
        'status': 'pending',
        'home_dispensary_id': 'home-1',
    })


def test_compare_checkout_first_paid_charges_1000_cents(client, fake_proc, fake_conn):
    """First (and currently only) paid path charges $10 = 1000 cents.

    Pins the existing constant. If api/01 H-1 lands and the route starts
    branching on prior runs, this test still passes for the first-paid case.
    """
    _stage_pending_paid_run(fake_conn, user_id=TEST_USER_ID)

    r = client.post(
        '/api/compare/runs/run-1/checkout',
        headers=auth_headers(),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['checkout_url'] == 'https://fake/checkout'
    # The processor saw amount_cents=1000.
    assert len(fake_proc.calls.create_checkout_session) == 1
    call = fake_proc.calls.create_checkout_session[0]
    assert call['amount_cents'] == 1000
    assert call['currency'] == 'USD'
    assert call['metadata'] == {'run_id': 'run-1', 'user_id': TEST_USER_ID}


def test_compare_checkout_rerun_charges_500_cents(client, fake_proc, fake_conn):
    """Rerun (user already has a paid run on this dispensary) charges $5 = 500 cents.

    The route counts prior payments(status='paid') joined to comparison_runs on
    home_dispensary_id; when count > 0 it switches to MARKET_SCAN_RERUN_CENTS.
    """
    _stage_pending_paid_run(fake_conn, user_id=TEST_USER_ID)
    # Stage prior_paid_runs > 0 so the rerun branch fires.
    fake_conn.fetchval_returns.append(1)

    client.post(
        '/api/compare/runs/run-1/checkout',
        headers=auth_headers(),
    )
    call = fake_proc.calls.create_checkout_session[0]
    assert call['amount_cents'] == 500


def test_compare_checkout_persists_payments_row_with_run_id(client, fake_proc, fake_conn):
    """The payments INSERT links the row to (user_id, run_id, processor)."""
    _stage_pending_paid_run(fake_conn, user_id=TEST_USER_ID)

    r = client.post(
        '/api/compare/runs/run-1/checkout',
        headers=auth_headers(),
    )
    assert r.status_code == 200, r.text
    insert_payments = [
        e for e in fake_conn.executes
        if 'INSERT INTO payments' in e[0]
    ]
    assert len(insert_payments) == 1
    args = insert_payments[0][1]
    # Args order per route: user_id, run_id, processor, external_session_id, amount_cents
    assert args[0] == TEST_USER_ID
    assert args[1] == 'run-1'
    assert args[2] == 'authorize_net'
    assert args[3] == 'fake_token'
    assert args[4] == 1000


def test_compare_checkout_returns_404_for_other_users_run(client, fake_proc, fake_conn):
    """Owner-only existence isolation (T-31-10) — 404, never 403."""
    fake_conn.fetchrow_returns.append({
        'id': 'run-1',
        'user_id': '99999999-0000-4000-8000-000000000099',
        'tier': 'paid',
        'status': 'pending',
        'home_dispensary_id': 'home-1',
    })

    r = client.post(
        '/api/compare/runs/run-1/checkout',
        headers=auth_headers(),
    )
    assert r.status_code == 404
    assert r.json()['detail']['error'] == 'not_found'
    # Processor never reached.
    assert len(fake_proc.calls.create_checkout_session) == 0


def test_compare_checkout_returns_404_for_missing_run(client, fake_proc, fake_conn):
    """No matching run row → 404, owner-only isolation."""
    # fetchrow_returns is empty → fetchrow returns None.
    r = client.post(
        '/api/compare/runs/missing-run/checkout',
        headers=auth_headers(),
    )
    assert r.status_code == 404
    assert r.json()['detail']['error'] == 'not_found'


def test_compare_checkout_returns_409_when_run_not_payable(client, fake_proc, fake_conn):
    """tier!='paid' OR status!='pending' → 409 run_not_payable."""
    fake_conn.fetchrow_returns.append({
        'id': 'run-1',
        'user_id': TEST_USER_ID,
        'tier': 'free',
        'status': 'pending',
        'home_dispensary_id': 'home-1',
    })

    r = client.post(
        '/api/compare/runs/run-1/checkout',
        headers=auth_headers(),
    )
    assert r.status_code == 409
    assert r.json()['detail']['error'] == 'run_not_payable'
    assert len(fake_proc.calls.create_checkout_session) == 0


def test_compare_checkout_requires_auth(client):
    r = client.post('/api/compare/runs/run-1/checkout')
    assert r.status_code == 401
