"""Tests for payment-handler error / edge paths (Wave 11 M-10).

api/services/payments/handlers.py:103, 139, 180-192 contains:
  - The payment_id fallback lookup branch in ``_lookup_payment`` (when
    external_session_id is unset but external_payment_id is set).
  - The "no payment row found" log+return branches in
    ``handle_payment_refunded`` / ``handle_payment_failed``.
  - The optional-enqueue branch in ``handle_payment_captured`` (run_id
    set but ``enqueue_run`` is None — Phase 36 admin-replay path).

The existing ``test_handlers.py`` covers the captured happy paths and the
refund happy path. These tests pin the unhappy paths so a future refactor
that swallows DB errors or short-circuits the audit log gets caught.
"""
from __future__ import annotations

from typing import Any

import pytest

from api.services.payments.handlers import (
    _lookup_payment,
    handle_payment_captured,
    handle_payment_failed,
    handle_payment_refunded,
)
from api.services.payments.processor import ProcessorEvent


class FakeConn:
    """Minimal asyncpg.Connection stand-in. Mirrors the helper in
    test_handlers.py but adds raise-on-execute support so we can test
    DB-error propagation."""

    def __init__(
        self,
        fetchrow_returns: list[Any] | None = None,
        execute_raises: Exception | None = None,
        fetchrow_raises: Exception | None = None,
    ) -> None:
        self.executes: list[tuple[str, tuple]] = []
        self.fetchrow_returns = list(fetchrow_returns or [])
        self.execute_raises = execute_raises
        self.fetchrow_raises = fetchrow_raises

    async def execute(self, sql: str, *args: Any) -> str:
        self.executes.append((sql, args))
        if self.execute_raises is not None:
            raise self.execute_raises
        return 'UPDATE 1'

    async def fetchrow(self, sql: str, *args: Any):
        self.executes.append((sql, args))
        if self.fetchrow_raises is not None:
            raise self.fetchrow_raises
        if self.fetchrow_returns:
            return self.fetchrow_returns.pop(0)
        return None


def _event(**overrides: Any) -> ProcessorEvent:
    base: dict[str, Any] = dict(
        processor='authorize_net',
        external_event_id='evt-1',
        event_type='payment.captured',
        external_session_id='sess-1',
        external_payment_id='pay-1',
        amount_cents=1000,
        card_last4='1111',
        metadata={},
    )
    base.update(overrides)
    return ProcessorEvent(**base)


# ---------------------------------------------------------------------------
# _lookup_payment — payment_id fallback branch
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_lookup_payment_falls_back_to_payment_id_when_session_id_unset() -> None:
    """When external_session_id is None, the helper queries by
    external_payment_id (refund webhooks may not carry the session_id)."""
    # Arrange
    payment_row = {'id': 'p1', 'run_id': 'r1', 'course_id': None,
                   'org_id': None, 'user_id': 'u1'}
    conn = FakeConn(fetchrow_returns=[payment_row])
    event = _event(external_session_id=None, external_payment_id='pay-xyz')

    # Act
    result = await _lookup_payment(conn, event)

    # Assert
    assert result == payment_row
    assert len(conn.executes) == 1
    sql, args = conn.executes[0]
    assert 'external_payment_id' in sql
    assert args == ('authorize_net', 'pay-xyz')


@pytest.mark.asyncio
async def test_lookup_payment_does_not_fall_through_when_session_id_set_but_unmatched() -> None:
    """If session_id is present but yields no row, the helper returns None
    immediately — it does NOT fall through to the payment_id query. Pins
    the comment in handlers.py:'don't double-lookup on dev replays'."""
    # Arrange
    conn = FakeConn(fetchrow_returns=[None])
    event = _event(external_session_id='sess-stale', external_payment_id='pay-1')

    # Act
    result = await _lookup_payment(conn, event)

    # Assert
    assert result is None
    # Single fetchrow only — no fallback query fired.
    assert len(conn.executes) == 1


@pytest.mark.asyncio
async def test_lookup_payment_returns_none_when_neither_id_set() -> None:
    # Arrange
    conn = FakeConn()
    event = _event(external_session_id=None, external_payment_id=None)

    # Act
    result = await _lookup_payment(conn, event)

    # Assert
    assert result is None
    # No fetchrow queries fired at all.
    assert conn.executes == []


@pytest.mark.asyncio
async def test_lookup_payment_propagates_db_errors() -> None:
    """A DB connection failure during lookup must NOT be swallowed —
    Procrastinate / FastAPI handle the retry."""
    # Arrange
    conn = FakeConn(fetchrow_raises=RuntimeError('connection lost'))
    event = _event()

    # Act / Assert
    with pytest.raises(RuntimeError, match='connection lost'):
        await _lookup_payment(conn, event)


# ---------------------------------------------------------------------------
# handle_payment_refunded — error and edge paths
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_handle_payment_refunded_no_payment_row_logs_and_returns() -> None:
    """Refund webhook for an unknown payment must log + return — never
    raise (would NACK the webhook and trigger processor retry storm)."""
    # Arrange
    conn = FakeConn(fetchrow_returns=[None])

    # Act
    await handle_payment_refunded(conn, _event(event_type='payment.refunded'))

    # Assert: only the lookup ran; no UPDATE / audit insert.
    assert len(conn.executes) == 1
    assert 'FROM payments' in conn.executes[0][0]


@pytest.mark.asyncio
async def test_handle_payment_refunded_skips_run_update_when_no_run_id() -> None:
    """Refund of a course (or org) purchase has no run_id — must skip the
    comparison_runs UPDATE branch. Audit insert + payments UPDATE still
    fire."""
    # Arrange
    conn = FakeConn(fetchrow_returns=[
        {'id': 'p1', 'run_id': None, 'course_id': 'course-1'},
    ])

    # Act
    await handle_payment_refunded(conn, _event(event_type='payment.refunded'))

    # Assert
    sqls = [e[0] for e in conn.executes]
    assert any("status = 'refunded'" in s and 'UPDATE payments' in s for s in sqls)
    assert any('payment_event_audit' in s for s in sqls)
    # Critical: no comparison_runs update.
    assert not any('UPDATE comparison_runs' in s for s in sqls)


@pytest.mark.asyncio
async def test_handle_payment_refunded_propagates_payments_update_error() -> None:
    """If the payments UPDATE fails, the exception propagates so the
    webhook handler can return 500 and the processor will retry."""
    # Arrange
    conn = FakeConn(
        fetchrow_returns=[{'id': 'p1', 'run_id': 'r1', 'course_id': None}],
        execute_raises=RuntimeError('db write failed'),
    )

    # Act / Assert
    with pytest.raises(RuntimeError, match='db write failed'):
        await handle_payment_refunded(conn, _event(event_type='payment.refunded'))


# ---------------------------------------------------------------------------
# handle_payment_failed — error and edge paths
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_handle_payment_failed_no_payment_row_logs_and_returns() -> None:
    # Arrange
    conn = FakeConn(fetchrow_returns=[None])

    # Act
    await handle_payment_failed(conn, _event(event_type='payment.failed'))

    # Assert
    assert len(conn.executes) == 1
    assert 'FROM payments' in conn.executes[0][0]


@pytest.mark.asyncio
async def test_handle_payment_failed_writes_audit_record() -> None:
    """The handler must insert into payment_event_audit even though it
    skips the comparison_runs branch — pin the audit-trail invariant."""
    # Arrange
    conn = FakeConn(fetchrow_returns=[
        {'id': 'p1', 'run_id': 'r1', 'course_id': None},
    ])

    # Act
    await handle_payment_failed(conn, _event(event_type='payment.failed'))

    # Assert
    sqls = [e[0] for e in conn.executes]
    assert any('payment_event_audit' in s for s in sqls)


@pytest.mark.asyncio
async def test_handle_payment_failed_propagates_db_error() -> None:
    # Arrange
    conn = FakeConn(
        fetchrow_returns=[{'id': 'p1', 'run_id': 'r1', 'course_id': None}],
        execute_raises=RuntimeError('write failure'),
    )

    # Act / Assert
    with pytest.raises(RuntimeError, match='write failure'):
        await handle_payment_failed(conn, _event(event_type='payment.failed'))


# ---------------------------------------------------------------------------
# handle_payment_captured — additional edge paths
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_handle_payment_captured_no_payment_row_logs_and_returns() -> None:
    # Arrange
    conn = FakeConn(fetchrow_returns=[None])

    # Act
    await handle_payment_captured(conn, _event(), enqueue_run=None)

    # Assert
    assert len(conn.executes) == 1


@pytest.mark.asyncio
async def test_handle_payment_captured_run_id_branch_skips_enqueue_when_none() -> None:
    """When enqueue_run callback is None (Phase 36 admin-replay path),
    the run UPDATE still fires but the procrastinate enqueue is skipped."""
    # Arrange
    conn = FakeConn(fetchrow_returns=[
        {'id': 'p1', 'run_id': 'r1', 'course_id': None,
         'org_id': None, 'user_id': 'u1', 'amount_cents': 1000},
    ])

    # Act
    await handle_payment_captured(conn, _event(), enqueue_run=None)

    # Assert
    sqls = [e[0] for e in conn.executes]
    assert any('UPDATE comparison_runs' in s for s in sqls)
    # Function returns without error even though enqueue_run is None.


@pytest.mark.asyncio
async def test_handle_payment_captured_propagates_db_error_on_payments_update() -> None:
    """A failure on the payments UPDATE must surface to the webhook caller
    so the processor retries (idempotency at the audit layer means the
    retry won't double-write)."""
    # Arrange
    conn = FakeConn(
        fetchrow_returns=[{'id': 'p1', 'run_id': 'r1', 'course_id': None,
                           'org_id': None, 'user_id': 'u1', 'amount_cents': 1000}],
        execute_raises=RuntimeError('update payments failed'),
    )

    # Act / Assert
    with pytest.raises(RuntimeError, match='update payments failed'):
        await handle_payment_captured(conn, _event(), enqueue_run=None)
