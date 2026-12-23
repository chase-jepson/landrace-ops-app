"""Integration tests for /api/payments/authorize-net/webhook.

Uses FakeProcessor so we never touch httpx or Authorize.net. The DB layer
uses a FakeConn that records SQL — same pattern as test_handlers.py."""
from __future__ import annotations

import os
from typing import Any

import pytest

os.environ.setdefault('ANET_API_LOGIN_ID', 'fake')
os.environ.setdefault('ANET_TRANSACTION_KEY', 'fake')
os.environ.setdefault('ANET_SIGNATURE_KEY', '0' * 64)

from fastapi.testclient import TestClient

from api.main import app
from api.services.payments.processor import ProcessorEvent
from api.tests.services.payments.fakes import FakeProcessor


class FakeConn:
    def __init__(self):
        self.executes: list[tuple[str, tuple]] = []
        self.fetchrow_returns: list[Any] = []
        self.execute_returns: list[str] = []  # for INSERT statuses (dedup gate)
        self._in_tx = False

    async def execute(self, sql, *args):
        self.executes.append((sql, args))
        if self.execute_returns:
            return self.execute_returns.pop(0)
        return 'INSERT 0 1'

    async def fetchrow(self, sql, *args):
        self.executes.append((sql, args))
        if self.fetchrow_returns:
            return self.fetchrow_returns.pop(0)
        return None

    def transaction(self):
        outer = self
        class _Ctx:
            async def __aenter__(self):
                outer._in_tx = True
                return outer
            async def __aexit__(self, *_):
                outer._in_tx = False
        return _Ctx()


class FakePool:
    def __init__(self, conn: FakeConn):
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
    from api.routers import payments as payments_router
    monkeypatch.setattr(payments_router, '_get_processor', lambda: fake_proc)
    monkeypatch.setattr(payments_router, '_get_pool_dep', lambda: FakePool(fake_conn))
    return TestClient(app)


def test_capture_webhook_inserts_dedup_and_dispatches(client, fake_proc, fake_conn):
    fake_proc.event_queue.append(ProcessorEvent(
        processor='authorize_net',
        external_event_id='evt-1',
        event_type='payment.captured',
        external_session_id='sess-1',
        external_payment_id='txn-1',
        amount_cents=1000,
        card_last4='1111',
        metadata={},
    ))
    # The dedup INSERT succeeds (INSERT 0 1) on first delivery
    fake_conn.execute_returns = ['INSERT 0 1']
    # _lookup_payment returns a run-bound row
    fake_conn.fetchrow_returns = [
        {'id': 'pay-1', 'run_id': 'run-1', 'course_id': None, 'org_id': None, 'user_id': 'user-1',
         'amount_cents': 1000},
    ]

    r = client.post(
        '/api/payments/authorize-net/webhook',
        content=b'{}',
        headers={'X-ANET-Signature': 'sha512=abc'},
    )
    assert r.status_code == 200
    body = r.json()
    assert body == {'ok': True}
    sqls = [e[0] for e in fake_conn.executes]
    assert any('payment_webhook_events' in s for s in sqls)
    assert any("status = 'paid'" in s for s in sqls)


def test_refund_webhook_dispatches_handle_payment_refunded(client, fake_proc, fake_conn):
    """payment.refunded event (lines 112-113) dispatches handle_payment_refunded,
    which flips payments.status to 'refunded'."""
    fake_proc.event_queue.append(ProcessorEvent(
        processor='authorize_net',
        external_event_id='evt-refund-1',
        event_type='payment.refunded',
        external_session_id='sess-r1',
        external_payment_id='txn-r1',
        amount_cents=1000,
        card_last4='1111',
        metadata={},
    ))
    fake_conn.execute_returns = ['INSERT 0 1']
    fake_conn.fetchrow_returns = [
        {'id': 'pay-r1', 'run_id': 'run-1', 'course_id': None},
    ]

    r = client.post(
        '/api/payments/authorize-net/webhook',
        content=b'{}',
        headers={'X-ANET-Signature': 'sha512=abc'},
    )
    assert r.status_code == 200
    sqls = [e[0] for e in fake_conn.executes]
    assert any("status = 'refunded'" in s and 'UPDATE payments' in s for s in sqls)


def test_failed_webhook_dispatches_handle_payment_failed(client, fake_proc, fake_conn):
    """payment.failed event (lines 114-115) dispatches handle_payment_failed,
    which flips payments.status to 'failed' without touching comparison_runs."""
    fake_proc.event_queue.append(ProcessorEvent(
        processor='authorize_net',
        external_event_id='evt-fail-1',
        event_type='payment.failed',
        external_session_id='sess-f1',
        external_payment_id='txn-f1',
        amount_cents=None,
        card_last4=None,
        metadata={},
    ))
    fake_conn.execute_returns = ['INSERT 0 1']
    fake_conn.fetchrow_returns = [
        {'id': 'pay-f1', 'run_id': 'run-1', 'course_id': None},
    ]

    r = client.post(
        '/api/payments/authorize-net/webhook',
        content=b'{}',
        headers={'X-ANET-Signature': 'sha512=abc'},
    )
    assert r.status_code == 200
    sqls = [e[0] for e in fake_conn.executes]
    assert any("status = 'failed'" in s and 'UPDATE payments' in s for s in sqls)
    # Crucially: no comparison_runs update
    assert not any('UPDATE comparison_runs' in s for s in sqls)


def test_duplicate_webhook_returns_duplicate_true(client, fake_proc, fake_conn):
    fake_proc.event_queue.append(ProcessorEvent(
        processor='authorize_net',
        external_event_id='evt-dup',
        event_type='payment.captured',
        external_session_id='sess-1',
        external_payment_id='txn-1',
        amount_cents=1000,
        card_last4='1111',
        metadata={},
    ))
    # ON CONFLICT DO NOTHING → 'INSERT 0 0'
    fake_conn.execute_returns = ['INSERT 0 0']

    r = client.post(
        '/api/payments/authorize-net/webhook',
        content=b'{}',
        headers={'X-ANET-Signature': 'sha512=abc'},
    )
    assert r.status_code == 200
    assert r.json() == {'ok': True, 'duplicate': True}
    # No payment update SQL should have run after the dedup short-circuit
    sqls = [e[0] for e in fake_conn.executes]
    assert not any("status = 'paid'" in s for s in sqls)
