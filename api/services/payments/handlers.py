"""Processor-agnostic webhook event handlers (Phase 36).

Receives a verified ProcessorEvent and dispatches DB writes.

Two ways to look up the payments row from the event:
  1. By external_session_id (set on capture webhooks via merchantReferenceId)
  2. By external_payment_id (set on refund webhooks via the original transId
     stored on the payments row at capture time)

Look up by session_id first; fall back to payment_id. Idempotency lives
ONE level up — payment_webhook_events PK conflict short-circuits before
we get here, so handlers don't have to be re-entrancy-safe themselves.

Webhook events are recorded in `public.payment_event_audit`, one row per
event. The legacy `payments.webhook_events` jsonb column was retired in
the 2026-05-03 cutover (migration 20260503160000). Idempotency at the
audit layer is enforced by the (payment_id, processor_event_id) unique
constraint.
"""
from __future__ import annotations

import json
import logging
from typing import Any
from collections.abc import Awaitable, Callable

import asyncpg

from api.services.payments.processor import ProcessorEvent

logger = logging.getLogger(__name__)

EnqueueRunFn = Callable[[str], Awaitable[None]] | None


async def record_payment_event(
    conn: asyncpg.Connection,
    payment_id: str,
    processor_event_id: str,
    event_type: str | None,
    payload: dict[str, Any] | None,
) -> None:
    """Insert a row into public.payment_event_audit, idempotent on the
    (payment_id, processor_event_id) pair.

    The handlers below already dedup at the payment_webhook_events PK
    layer, so in practice this INSERT runs at most once per real event.
    The ON CONFLICT clause is belt-and-suspenders for retry storms and
    backfill replays.
    """
    await conn.execute(
        '''
        INSERT INTO public.payment_event_audit
          (payment_id, processor_event_id, event_type, payload)
        VALUES ($1, $2, $3, $4::jsonb)
        ON CONFLICT (payment_id, processor_event_id) DO NOTHING
        ''',
        payment_id,
        processor_event_id,
        event_type,
        json.dumps(payload) if payload is not None else None,
    )


async def handle_payment_captured(
    conn: asyncpg.Connection,
    event: ProcessorEvent,
    *,
    enqueue_run: EnqueueRunFn,
) -> None:
    """payment.captured → flip payments.status, dispatch by target.

    Branches:
      - run_id set: flip comparison_runs.status='paid' + enqueue worker
      - course_id set: insert user_course_access row
      - org_id set: start the plan that the organization paid for

    The amount must equal the price that checkout saved. Otherwise the payment
    stays pending, nothing opens, and the event is logged and kept on record
    for a person to check.
    """
    payment = await _lookup_payment(conn, event)
    if payment is None:
        # ECC silent-failure L-3: in dev this is a stale-replay; in prod
        # this is a real signal (mid-deploy data loss, processor bug,
        # manual DB cleanup that didn't clear webhook subscriptions). Log
        # so the admin error dashboard catches it. Volume should be ~zero
        # in healthy prod.
        logger.warning(
            'webhook_payment_not_found processor=%s session_id=%s '
            'payment_id=%s event_type=%s',
            event.processor, event.external_session_id,
            event.external_payment_id, event.event_type,
        )
        return

    audit_payload = {
        'id': event.external_event_id,
        'type': event.event_type,
        'amount_cents': event.amount_cents,
    }
    if event.amount_cents != payment['amount_cents']:
        logger.error(
            'webhook_amount_mismatch payment=%s external_payment_id=%s '
            'expected_cents=%s amount_cents=%s',
            payment['id'], event.external_payment_id,
            payment['amount_cents'], event.amount_cents,
        )
        await record_payment_event(
            conn,
            payment_id=payment['id'],
            processor_event_id=event.external_event_id,
            event_type='payment.amount_mismatch',
            payload={
                **audit_payload,
                'expected_cents': payment['amount_cents'],
                'external_payment_id': event.external_payment_id,
            },
        )
        return

    await conn.execute(
        '''
        UPDATE payments
        SET status = 'paid',
            external_payment_id = $1,
            card_last4 = $2,
            updated_at = now()
        WHERE id = $3
        ''',
        event.external_payment_id,
        event.card_last4,
        payment['id'],
    )
    await record_payment_event(
        conn,
        payment_id=payment['id'],
        processor_event_id=event.external_event_id,
        event_type=event.event_type,
        payload=audit_payload,
    )

    if payment.get('run_id'):
        await conn.execute(
            '''
            UPDATE comparison_runs
            SET status = 'paid',
                external_session_id = $1
            WHERE id = $2 AND status = 'pending'
            ''',
            event.external_session_id,
            payment['run_id'],
        )
        if enqueue_run is not None:
            await enqueue_run(payment['run_id'])

    elif payment.get('course_id'):
        # granted_via must match the CHECK constraint on user_course_access
        # (allowed values: 'stripe','authorize_net','admin','migration','org_grant').
        # The 'authorize_net' value was added in
        # 20260503020000_user_course_access_grant_via_authorize_net.sql; if a new
        # processor lands, widen the constraint in a fresh migration before
        # changing the literal here.
        await conn.execute(
            '''
            INSERT INTO public.user_course_access
              (user_id, course_id, granted_via, granted_at, external_session_id)
            VALUES ($1, $2, 'authorize_net', now(), $3)
            ON CONFLICT (user_id, course_id) DO NOTHING
            ''',
            payment['user_id'],
            payment['course_id'],
            event.external_session_id,
        )

    elif payment.get('org_id'):
        await conn.execute(
            'UPDATE organizations SET plan_tier = $1 WHERE id = $2',
            payment['org_plan_tier'],
            payment['org_id'],
        )

    # TODO(payments-telemetry): emit `stripe_checkout_completed` here once
    # we have a session_id at webhook time. The schema event exists
    # (events/schema.yaml) and the admin compare/training dashboards query
    # it, but emit_event_server requires session_id and webhook payloads
    # don't carry the landraceops_sid cookie. Phase 3.5 M-1 reclassified
    # this to a known gap rather than fixing in-place.


async def handle_payment_refunded(conn: asyncpg.Connection, event: ProcessorEvent) -> None:
    """payment.refunded → flip payments + comparison_runs to refunded."""
    payment = await _lookup_payment(conn, event)
    if payment is None:
        # ECC silent-failure L-3: see handle_payment_captured for rationale.
        logger.warning(
            'webhook_payment_not_found processor=%s session_id=%s '
            'payment_id=%s event_type=%s',
            event.processor, event.external_session_id,
            event.external_payment_id, event.event_type,
        )
        return

    audit_payload = {
        'id': event.external_event_id,
        'type': event.event_type,
    }
    await conn.execute(
        '''
        UPDATE payments
        SET status = 'refunded',
            updated_at = now()
        WHERE id = $1
        ''',
        payment['id'],
    )
    await record_payment_event(
        conn,
        payment_id=payment['id'],
        processor_event_id=event.external_event_id,
        event_type=event.event_type,
        payload=audit_payload,
    )

    if payment.get('run_id'):
        await conn.execute(
            '''
            UPDATE comparison_runs
            SET status = 'refunded'
            WHERE id = $1
            ''',
            payment['run_id'],
        )


async def handle_payment_failed(conn: asyncpg.Connection, event: ProcessorEvent) -> None:
    """payment.failed → flip payments.status='failed'.

    We DO NOT touch comparison_runs — a failed paid run stays in 'pending'
    so the user can retry checkout. This matches Stripe behavior."""
    payment = await _lookup_payment(conn, event)
    if payment is None:
        # ECC silent-failure L-3: see handle_payment_captured for rationale.
        logger.warning(
            'webhook_payment_not_found processor=%s session_id=%s '
            'payment_id=%s event_type=%s',
            event.processor, event.external_session_id,
            event.external_payment_id, event.event_type,
        )
        return

    audit_payload = {
        'id': event.external_event_id,
        'type': event.event_type,
    }
    await conn.execute(
        '''
        UPDATE payments
        SET status = 'failed',
            updated_at = now()
        WHERE id = $1
        ''',
        payment['id'],
    )
    await record_payment_event(
        conn,
        payment_id=payment['id'],
        processor_event_id=event.external_event_id,
        event_type=event.event_type,
        payload=audit_payload,
    )


async def _lookup_payment(conn: asyncpg.Connection, event: ProcessorEvent) -> dict[str, Any] | None:
    """Resolve a payments row from a webhook event.

    Try external_session_id first (capture webhooks carry merchantReferenceId).
    Fall back to external_payment_id (refund webhooks may not carry the
    session_id when the payment intent has been archived).
    """
    if event.external_session_id:
        row = await conn.fetchrow(
            '''
            SELECT id, run_id, course_id, org_id, org_plan_tier, user_id, amount_cents
            FROM payments
            WHERE processor = $1 AND external_session_id = $2
            ''',
            event.processor,
            event.external_session_id,
        )
        if row is not None:
            return dict(row) if hasattr(row, 'keys') else row
        # Session-id was present but not found — don't fall through to
        # payment_id; that would double-lookup on dev replays.
        return None
    if event.external_payment_id:
        row = await conn.fetchrow(
            '''
            SELECT id, run_id, course_id, org_id, org_plan_tier, user_id, amount_cents
            FROM payments
            WHERE processor = $1 AND external_payment_id = $2
            ''',
            event.processor,
            event.external_payment_id,
        )
        if row is not None:
            return dict(row) if hasattr(row, 'keys') else row
    return None
