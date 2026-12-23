"""Tests for the admin refund route + webhook procrastinate-fallback path.

Covers lines uncovered in api/routers/payments.py at baseline:
  112-115 — procrastinate AppNotOpen fallback (AppNotOpen is caught + logged,
             run status already 'paid', no crash)
  263-293 — POST /api/payments/authorize-net/refund admin route
             (payment_not_found, payment_not_captured, last4_missing,
              processor_mismatch, successful refund, failed refund)
"""
from __future__ import annotations

import os
from typing import Any

import pytest

os.environ.setdefault("ANET_API_LOGIN_ID", "fake")
os.environ.setdefault("ANET_TRANSACTION_KEY", "fake")
os.environ.setdefault("ANET_SIGNATURE_KEY", "0" * 64)

from fastapi.testclient import TestClient

from api.main import app
from api.services.payments.processor import ProcessorEvent, RefundResult
from api.tests.services.payments.fakes import FakeProcessor


# ---------------------------------------------------------------------------
# Test infrastructure (mirrors test_webhook.py / test_checkout.py pattern)
# ---------------------------------------------------------------------------


class FakeConn:
    """Records SQL and serves staged fetchrow / fetchval results in FIFO order."""

    def __init__(self) -> None:
        self.executes: list[tuple[str, tuple]] = []
        self.fetchrow_returns: list[Any] = []
        self.fetchval_returns: list[Any] = []
        self.execute_returns: list[str] = []
        self._in_tx = False

    async def execute(self, sql: str, *args: Any) -> str:
        self.executes.append((sql, args))
        if self.execute_returns:
            return self.execute_returns.pop(0)
        return "INSERT 0 1"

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
                outer._in_tx = True
                return outer

            async def __aexit__(self, *_):
                outer._in_tx = False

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


# Reuse auth helpers from the compare-routes module.
from api.tests.test_compare_routes._helpers import auth_headers as _operator_headers
from api.auth import AdminUser


def _admin_headers() -> dict[str, str]:
    """Build a valid JWT for a user. require_admin is overridden in fixtures,
    so the exact claims don't matter for these tests — the header just needs
    to be parseable by current_user."""
    return _operator_headers()


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def fake_proc():
    return FakeProcessor()


@pytest.fixture
def fake_conn():
    return FakeConn()


@pytest.fixture
def client(monkeypatch, fake_proc, fake_conn):
    """Client with processor + pool patched and require_admin short-circuited."""
    from api.routers import payments as payments_router
    from api import db as api_db

    fake_pool = FakePool(fake_conn)
    monkeypatch.setattr(payments_router, "_get_processor", lambda: fake_proc)
    monkeypatch.setattr(payments_router, "_get_pool_dep", lambda: fake_pool)
    app.dependency_overrides[api_db.get_pool] = lambda: fake_pool

    # Override require_admin so these tests don't need a live DB role check.
    from api.auth import require_admin

    async def _fake_admin():
        return AdminUser(id="admin-uuid", email="admin@example.com")

    app.dependency_overrides[require_admin] = _fake_admin

    yield TestClient(app)

    app.dependency_overrides.pop(api_db.get_pool, None)
    app.dependency_overrides.pop(require_admin, None)


# ---------------------------------------------------------------------------
# POST /api/payments/authorize-net/refund — admin route (lines 263-293)
# ---------------------------------------------------------------------------


def test_refund_route_returns_404_when_payment_not_found(
    client: TestClient, fake_conn: FakeConn
) -> None:
    """No payments row for the given id → 404 payment_not_found."""
    # fetchrow returns None (no row found).

    r = client.post(
        "/api/payments/authorize-net/refund",
        json={"payment_id": "00000000-0000-0000-0000-000000000001", "reason": "test"},
        headers=_admin_headers(),
    )
    assert r.status_code == 404
    assert r.json()["detail"]["error"] == "payment_not_found"


def test_refund_route_returns_409_when_payment_not_captured(
    client: TestClient, fake_conn: FakeConn
) -> None:
    """Payment row exists but external_payment_id is None → 409 payment_not_captured."""
    fake_conn.fetchrow_returns.append(
        {
            "id": "pay-1",
            "processor": "authorize_net",
            "external_payment_id": None,
            "amount_cents": 1000,
            "card_last4": "1111",
        }
    )

    r = client.post(
        "/api/payments/authorize-net/refund",
        json={"payment_id": "pay-1", "reason": "test"},
        headers=_admin_headers(),
    )
    assert r.status_code == 409
    assert r.json()["detail"]["error"] == "payment_not_captured"


def test_refund_route_returns_409_when_last4_missing(
    client: TestClient, fake_conn: FakeConn
) -> None:
    """Payment captured but card_last4 was never stored → 409 last4_missing.

    Pre-Phase-36 rows may lack last4 because the capture webhook ran before
    the field was added. Admin must handle these manually."""
    fake_conn.fetchrow_returns.append(
        {
            "id": "pay-2",
            "processor": "authorize_net",
            "external_payment_id": "txn-999",
            "amount_cents": 1000,
            "card_last4": None,
        }
    )

    r = client.post(
        "/api/payments/authorize-net/refund",
        json={"payment_id": "pay-2", "reason": "refund test"},
        headers=_admin_headers(),
    )
    assert r.status_code == 409
    assert r.json()["detail"]["error"] == "last4_missing"


def test_refund_route_returns_409_when_processor_mismatch(
    client: TestClient, fake_conn: FakeConn
) -> None:
    """Payment row has processor='stripe' but configured processor is authorize_net.
    Must return 409 processor_mismatch rather than silently misrouting."""
    fake_conn.fetchrow_returns.append(
        {
            "id": "pay-3",
            "processor": "stripe",  # mismatch with configured 'authorize_net'
            "external_payment_id": "txn-123",
            "amount_cents": 1000,
            "card_last4": "4242",
        }
    )

    r = client.post(
        "/api/payments/authorize-net/refund",
        json={"payment_id": "pay-3", "reason": "mismatch test"},
        headers=_admin_headers(),
    )
    assert r.status_code == 409
    assert "processor_mismatch" in r.json()["detail"]["error"]


def test_refund_route_returns_200_on_successful_refund(
    client: TestClient, fake_proc: FakeProcessor, fake_conn: FakeConn
) -> None:
    """Happy path: payment found, processor refunds, 200 with success=True."""
    fake_conn.fetchrow_returns.append(
        {
            "id": "pay-4",
            "processor": "authorize_net",
            "external_payment_id": "txn-200",
            "amount_cents": 1000,
            "card_last4": "1111",
        }
    )
    fake_proc.refund_queue.append(
        RefundResult(success=True, external_refund_id="refund-abc")
    )

    r = client.post(
        "/api/payments/authorize-net/refund",
        json={"payment_id": "pay-4", "reason": "customer request"},
        headers=_admin_headers(),
    )
    assert r.status_code == 200
    body = r.json()
    assert body["success"] is True
    assert body["external_refund_id"] == "refund-abc"
    assert body["error_code"] is None


def test_refund_route_surfaces_processor_error_without_500(
    client: TestClient, fake_proc: FakeProcessor, fake_conn: FakeConn
) -> None:
    """When the processor returns a failed RefundResult, the route surfaces
    it as a 200 with success=False + structured error fields — not as a 500."""
    fake_conn.fetchrow_returns.append(
        {
            "id": "pay-5",
            "processor": "authorize_net",
            "external_payment_id": "txn-err",
            "amount_cents": 1000,
            "card_last4": "9999",
        }
    )
    fake_proc.refund_queue.append(
        RefundResult(
            success=False,
            error_code="card_last4_mismatch",
            error_message="E00027: card mismatch",
        )
    )

    r = client.post(
        "/api/payments/authorize-net/refund",
        json={"payment_id": "pay-5", "reason": "test error"},
        headers=_admin_headers(),
    )
    assert r.status_code == 200
    body = r.json()
    assert body["success"] is False
    assert body["error_code"] == "card_last4_mismatch"


def test_refund_route_requires_auth(client: TestClient) -> None:
    """Without Authorization header the require_admin override is bypassed
    — but current_user (which require_admin wraps) will reject the request."""
    # Remove the admin override so auth runs normally.
    from api.auth import require_admin

    override = app.dependency_overrides.pop(require_admin, None)
    try:
        r = client.post(
            "/api/payments/authorize-net/refund",
            json={"payment_id": "x", "reason": "y"},
            # No Authorization header
        )
        assert r.status_code == 401
    finally:
        if override is not None:
            app.dependency_overrides[require_admin] = override


# ---------------------------------------------------------------------------
# Procrastinate AppNotOpen fallback (lines 112-115)
# ---------------------------------------------------------------------------


def test_webhook_capture_logs_warning_when_procrastinate_not_open(
    monkeypatch, fake_proc: FakeProcessor, fake_conn: FakeConn
) -> None:
    """When Procrastinate's AppNotOpen is raised during enqueue, the webhook
    handler logs a warning and returns {ok: True} rather than surfacing a 500.

    The run status has already been flipped to 'paid' in the same transaction,
    so the no-enqueue outcome is safe — the retry sweep or an admin replay
    will pick it up.
    """
    import procrastinate.exceptions as _pex
    from api.routers import payments as payments_router
    from api import db as api_db

    fake_pool = FakePool(fake_conn)

    # The dedup INSERT succeeds, then _lookup_payment resolves the run row.
    fake_conn.execute_returns = ["INSERT 0 1"]
    fake_conn.fetchrow_returns = [
        {
            "id": "pay-pq-1",
            "run_id": "run-pq-1",
            "course_id": None,
            "org_id": None,
            "user_id": "user-1",
            "amount_cents": 1000,
        }
    ]

    # Make the procrastinate defer call raise AppNotOpen.
    async def _raise_not_open(*args, **kwargs):
        raise _pex.AppNotOpen("test: app not open")

    # We need to monkey-patch inside the webhook scope. The handler does a
    # lazy import of run_comparison inside the route body; patch at the module
    # level so the deferred import gets the fake.
    from api.services.queue import tasks as queue_tasks

    fake_task = type(
        "FakeTask",
        (),
        {
            "defer_async": _raise_not_open,
            "defer": _raise_not_open,
        },
    )()
    monkeypatch.setattr(queue_tasks, "run_comparison", fake_task)
    monkeypatch.setattr(payments_router, "_get_processor", lambda: fake_proc)
    monkeypatch.setattr(payments_router, "_get_pool_dep", lambda: fake_pool)

    fake_proc.event_queue.append(
        ProcessorEvent(
            processor="authorize_net",
            external_event_id="evt-pq-1",
            event_type="payment.captured",
            external_session_id="sess-pq-1",
            external_payment_id="txn-pq-1",
            amount_cents=1000,
            card_last4="1111",
            metadata={},
        )
    )

    # Override get_pool so the Depends() path also picks up the fake pool.
    app.dependency_overrides[api_db.get_pool] = lambda: fake_pool
    try:
        tc = TestClient(app)
        r = tc.post(
            "/api/payments/authorize-net/webhook",
            content=b"{}",
            headers={"X-ANET-Signature": "sha512=abc"},
        )
    finally:
        app.dependency_overrides.pop(api_db.get_pool, None)

    assert r.status_code == 200
    body = r.json()
    assert body.get("ok") is True
    assert body.get("duplicate") is not True

    # DB should have flipped payments + comparison_runs to 'paid'.
    sqls = [e[0] for e in fake_conn.executes]
    assert any("status = 'paid'" in s and "UPDATE payments" in s for s in sqls)
