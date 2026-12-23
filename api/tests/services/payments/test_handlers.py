"""Unit tests for the processor-agnostic event handlers.

Uses a fake asyncpg connection that records SQL + params. We're not
testing real DB behavior — the integration test in test_payments/test_webhook.py
does that with a live pool.
"""
from __future__ import annotations

from typing import Any

import pytest

from api.services.payments.handlers import (
    handle_payment_captured,
    handle_payment_failed,
    handle_payment_refunded,
)
from api.services.payments.processor import ProcessorEvent


class FakeConn:
    def __init__(self, fetchrow_returns: list[Any] | None = None) -> None:
        self.executes: list[tuple[str, tuple]] = []
        self.fetchrow_returns = list(fetchrow_returns or [])

    async def execute(self, sql: str, *args: Any) -> str:
        self.executes.append((sql, args))
        return 'UPDATE 1'

    async def fetchrow(self, sql: str, *args: Any):
        self.executes.append((sql, args))
        if self.fetchrow_returns:
            return self.fetchrow_returns.pop(0)
        return None


def _capture_event(**overrides) -> ProcessorEvent:
    base = dict(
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


@pytest.mark.asyncio
async def test_payment_captured_for_run_updates_payments_and_run():
    """Phase 32 branch: external_session_id resolves to a payments row
    with run_id set → flip payments to paid, flip comparison_runs to paid,
    enqueue procrastinate task."""
    conn = FakeConn(fetchrow_returns=[
        # Lookup payments row by external_session_id
        {'id': 'pay-uuid-1', 'run_id': 'run-1', 'course_id': None, 'org_id': None, 'user_id': 'user-1',
         'amount_cents': 1000},
    ])
    enqueued: list[str] = []

    async def fake_enqueue(run_id: str) -> None:
        enqueued.append(run_id)

    await handle_payment_captured(conn, _capture_event(), enqueue_run=fake_enqueue)

    sqls = [e[0] for e in conn.executes]
    # 1. fetchrow lookup
    assert any('FROM payments' in s for s in sqls)
    # 2. UPDATE payments SET status='paid'
    assert any("status = 'paid'" in s and 'UPDATE payments' in s for s in sqls)
    # 3. UPDATE comparison_runs SET status='paid'
    assert any('UPDATE comparison_runs' in s for s in sqls)
    assert enqueued == ['run-1']


@pytest.mark.asyncio
async def test_payment_captured_for_course_grants_access():
    """Academy individual branch."""
    conn = FakeConn(fetchrow_returns=[
        {'id': 'pay-uuid-2', 'run_id': None, 'course_id': 'course-1', 'org_id': None, 'user_id': 'user-1',
         'amount_cents': 1000},
    ])

    await handle_payment_captured(conn, _capture_event(), enqueue_run=None)

    sqls = [e[0] for e in conn.executes]
    assert any('UPDATE payments' in s for s in sqls)
    assert any('user_course_access' in s for s in sqls)


@pytest.mark.asyncio
async def test_payment_captured_for_course_uses_granted_via_in_db_check_constraint():
    """Phase 3.7 review C-1 regression test.

    The Authorize.net handler inserts ``granted_via='authorize_net'`` into
    public.user_course_access. The DB CHECK constraint
    (20260503020000_user_course_access_grant_via_authorize_net.sql) restricts
    granted_via to a fixed allow-list. If the handler literal drifts from that
    list, every academy purchase silently fails with a constraint violation.

    This test pins the literal to the live constraint by re-reading the
    migration file at runtime and asserting the inserted value is a member.
    """
    from pathlib import Path
    import re

    conn = FakeConn(fetchrow_returns=[
        {
            'id': 'pay-uuid-c1', 'run_id': None, 'course_id': 'course-1',
            'org_id': None, 'user_id': 'user-1', 'amount_cents': 1000,
        },
    ])

    await handle_payment_captured(conn, _capture_event(), enqueue_run=None)

    insert_sqls = [
        sql for sql, _ in conn.executes
        if 'INSERT INTO public.user_course_access' in sql
    ]
    assert insert_sqls, 'expected an INSERT into user_course_access'

    inserted_value_match = re.search(
        r"granted_via,[^)]*\)\s*VALUES\s*\(\s*\$1\s*,\s*\$2\s*,\s*'([^']+)'",
        insert_sqls[0],
    )
    assert inserted_value_match, (
        f'could not extract granted_via literal from SQL: {insert_sqls[0]!r}'
    )
    granted_via_literal = inserted_value_match.group(1)

    migration_path = (
        Path(__file__).resolve().parents[4]
        / 'supabase'
        / 'migrations'
        / '20260503020000_user_course_access_grant_via_authorize_net.sql'
    )
    migration_sql = migration_path.read_text(encoding='utf-8')
    allowed_match = re.search(
        r'check\s*\(\s*granted_via\s+in\s*\(([^)]+)\)\)',
        migration_sql,
        flags=re.IGNORECASE,
    )
    assert allowed_match, 'could not parse allow-list from migration'
    allowed_values = {
        token.strip().strip("'") for token in allowed_match.group(1).split(',')
    }

    assert granted_via_literal in allowed_values, (
        f"handlers.py inserts granted_via={granted_via_literal!r} but the live "
        f"DB CHECK constraint only allows {sorted(allowed_values)!r}. Either "
        f"add the value to the migration or change the handler literal."
    )


@pytest.mark.asyncio
async def test_payment_captured_no_payment_row_is_idempotent():
    """If we receive a captured webhook with no matching payments row,
    we ack and skip (don't crash). This handles dev replays / unknown
    sessions."""
    conn = FakeConn(fetchrow_returns=[None])

    await handle_payment_captured(conn, _capture_event(), enqueue_run=None)
    # Single fetchrow + nothing else
    assert len(conn.executes) == 1


@pytest.mark.asyncio
async def test_payment_refunded_flips_run_and_payment():
    """Refund branch: external_payment_id resolves to a payments row →
    flip both that row and its comparison_runs.status to refunded."""
    conn = FakeConn(fetchrow_returns=[
        {'id': 'pay-uuid-1', 'run_id': 'run-1', 'course_id': None},
    ])

    event = _capture_event(event_type='payment.refunded')
    await handle_payment_refunded(conn, event)

    sqls = [e[0] for e in conn.executes]
    assert any("status = 'refunded'" in s and 'UPDATE payments' in s for s in sqls)
    assert any('UPDATE comparison_runs' in s for s in sqls)


@pytest.mark.asyncio
async def test_payment_failed_flips_payment_only():
    """Failed branch flips payments.status and leaves comparison_runs alone
    (a failed paid run stays in 'pending' so the user can retry)."""
    conn = FakeConn(fetchrow_returns=[
        {'id': 'pay-uuid-1', 'run_id': 'run-1', 'course_id': None},
    ])

    event = _capture_event(event_type='payment.failed')
    await handle_payment_failed(conn, event)

    sqls = [e[0] for e in conn.executes]
    assert any("status = 'failed'" in s and 'UPDATE payments' in s for s in sqls)
    # Crucially: NO comparison_runs update
    assert not any('UPDATE comparison_runs' in s for s in sqls)
