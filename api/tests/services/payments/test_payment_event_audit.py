"""Unit tests for record_payment_event.

Exercises:
  - Insert path writes the expected SQL shape against payment_event_audit.
  - Duplicate (payment_id, processor_event_id) is a no-op via ON CONFLICT.
  - payload=None becomes a SQL NULL.

The FakeConn here is a thin extension of the FakePool/FakeConn pattern used
across api/tests; it tracks an in-memory "audit table" so the duplicate
test can assert no second row was written.
"""
from __future__ import annotations

import json
from typing import Any

import pytest

from api.services.payments.handlers import record_payment_event


class FakeAuditConn:
    """Fake asyncpg connection that simulates payment_event_audit ON CONFLICT.

    Records every execute() in `executes` and tracks (payment_id,
    processor_event_id) pairs in `seen_keys`. A duplicate INSERT against
    the audit table returns the standard 'INSERT 0 0' status (matching
    asyncpg behavior on ON CONFLICT DO NOTHING with no row inserted).
    Non-audit SQL is recorded but not de-duped.
    """

    def __init__(self) -> None:
        self.executes: list[tuple[str, tuple]] = []
        self.seen_keys: set[tuple[str, str]] = set()
        self.audit_rows: list[dict[str, Any]] = []

    async def execute(self, sql: str, *args: Any) -> str:
        self.executes.append((sql, args))
        if 'payment_event_audit' not in sql:
            return 'UPDATE 1'
        # args order matches the helper:
        # (payment_id, processor_event_id, event_type, payload_json)
        payment_id, processor_event_id, event_type, payload_json = args
        key = (payment_id, processor_event_id)
        if key in self.seen_keys:
            return 'INSERT 0 0'
        self.seen_keys.add(key)
        self.audit_rows.append(
            {
                'payment_id': payment_id,
                'processor_event_id': processor_event_id,
                'event_type': event_type,
                'payload': json.loads(payload_json) if payload_json else None,
            }
        )
        return 'INSERT 0 1'


@pytest.mark.asyncio
async def test_record_payment_event_inserts_row():
    """Happy path: helper writes one row with the expected payload."""
    conn = FakeAuditConn()

    await record_payment_event(
        conn,
        payment_id='pay-1',
        processor_event_id='evt-1',
        event_type='payment.captured',
        payload={'id': 'evt-1', 'type': 'payment.captured', 'amount_cents': 1000},
    )

    assert len(conn.audit_rows) == 1
    row = conn.audit_rows[0]
    assert row['payment_id'] == 'pay-1'
    assert row['processor_event_id'] == 'evt-1'
    assert row['event_type'] == 'payment.captured'
    assert row['payload'] == {
        'id': 'evt-1',
        'type': 'payment.captured',
        'amount_cents': 1000,
    }
    # SQL shape: ON CONFLICT clause must be present.
    sql = conn.executes[0][0]
    assert 'INSERT INTO public.payment_event_audit' in sql
    assert 'ON CONFLICT (payment_id, processor_event_id) DO NOTHING' in sql


@pytest.mark.asyncio
async def test_record_payment_event_is_idempotent():
    """Duplicate (payment_id, processor_event_id) results in only one row."""
    conn = FakeAuditConn()

    payload = {'id': 'evt-dup', 'type': 'payment.captured'}
    for _ in range(3):
        await record_payment_event(
            conn,
            payment_id='pay-1',
            processor_event_id='evt-dup',
            event_type='payment.captured',
            payload=payload,
        )

    # Three execute attempts, but only one row landed in the audit table.
    assert len(conn.executes) == 3
    assert len(conn.audit_rows) == 1


@pytest.mark.asyncio
async def test_record_payment_event_handles_null_payload():
    """payload=None becomes a SQL NULL (not the string 'null')."""
    conn = FakeAuditConn()

    await record_payment_event(
        conn,
        payment_id='pay-1',
        processor_event_id='evt-1',
        event_type=None,
        payload=None,
    )

    assert len(conn.audit_rows) == 1
    assert conn.audit_rows[0]['payload'] is None
    assert conn.executes[0][1][3] is None
