"""Phase 36 — payment routes (replaces stripe_webhook + Stripe-touching
parts of compare.py and admin.py).

Routes:
  POST /api/compare/runs/{run_id}/checkout
       Mints a hosted-form session for a paid run. Replaces the inline
       create_checkout_session() call previously in compare.py.
  POST /api/payments/authorize-net/webhook
       Public — Authorize.net hits it from their infra. Signature is the
       only auth.
  POST /api/payments/authorize-net/refund
       Admin-only. Used by /admin/revenue.

Per-processor routes (not a generic /api/payments/webhook with a selector
query param) — webhook endpoints are a security boundary; selector-free
routes eliminate a class of header-spoofing bugs.
"""
from __future__ import annotations

import logging
import os

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from api.auth import AdminUser, current_user, require_admin
from api.db import get_pool
from api.services.feature_flags import is_feature_enabled
from api.services.payments.factory import get_processor
from api.services.payments.handlers import (
    handle_payment_captured,
    handle_payment_failed,
    handle_payment_refunded,
)
from api.services.payments.pricing import (
    MARKET_SCAN_FIRST_PAID_CENTS,
    MARKET_SCAN_RERUN_CENTS,
)
from api.services.payments.processor import (
    PaymentProcessor,
    WebhookVerificationError,
)

log = logging.getLogger('phase36.payments')

router = APIRouter()


# Indirection wrappers so tests can monkeypatch the processor and pool
# without depending on FastAPI's Depends() override mechanism. The handler
# bodies always call these wrappers — never the imports directly.
def _get_processor() -> PaymentProcessor:
    return get_processor()


def _get_pool_dep():
    return get_pool()


# ---- Webhook -------------------------------------------------------------


@router.post('/api/payments/authorize-net/webhook')
async def authorize_net_webhook(req: Request) -> dict:
    """Verify + dispatch an Authorize.net webhook event.

    Idempotency: payment_webhook_events PK is (processor, external_event_id);
    on conflict we return {ok: true, duplicate: true} without re-dispatching.
    The dedup INSERT and the dispatch run in ONE transaction so partial
    writes can't mark an event "done" while leaving the DB inconsistent.
    """
    raw_body = await req.body()
    sig = req.headers.get('X-ANET-Signature', '')

    proc = _get_processor()
    try:
        event = await proc.verify_webhook(raw_body=raw_body, signature_header=sig)
    except WebhookVerificationError as e:
        log.warning('payments_webhook: verification failed: %s', e)
        raise HTTPException(status_code=400, detail={'error': str(e)})

    pool = _get_pool_dep()
    async with pool.acquire() as conn:
        async with conn.transaction():
            insert_status = await conn.execute(
                '''
                INSERT INTO payment_webhook_events
                  (processor, external_event_id, event_type)
                VALUES ($1, $2, $3)
                ON CONFLICT (processor, external_event_id) DO NOTHING
                ''',
                event.processor, event.external_event_id, event.event_type,
            )
            if insert_status == 'INSERT 0 0':
                return {'ok': True, 'duplicate': True}

            if event.event_type == 'payment.captured':
                from api.services.queue.tasks import run_comparison
                import procrastinate.exceptions as _pex

                async def _enqueue_run(run_id: str) -> None:
                    try:
                        defer = getattr(run_comparison, 'defer_async', None) or run_comparison.defer
                        await defer(run_id=run_id)
                    except _pex.AppNotOpen:
                        # Procrastinate pool not available (e.g. tests without
                        # a live worker). Log and continue — the run status is
                        # already flipped to 'paid'; the operator can manually
                        # re-trigger or the retry-sweep will pick it up.
                        log.warning('payments_webhook: procrastinate not open, skipping enqueue for run %s', run_id)

                await handle_payment_captured(conn, event, enqueue_run=_enqueue_run)
            elif event.event_type == 'payment.refunded':
                await handle_payment_refunded(conn, event)
            elif event.event_type == 'payment.failed':
                await handle_payment_failed(conn, event)
            # else: should be unreachable — verify_webhook raises on
            # unsupported event types.

    return {'ok': True}


# ---- Checkout (relocated from compare.py) -------------------------------


class CheckoutResponse(BaseModel):
    checkout_url: str


@router.post('/api/compare/runs/{run_id}/checkout', response_model=CheckoutResponse)
async def compare_checkout(
    run_id: str,
    user=Depends(current_user),
    pool=Depends(get_pool),
) -> CheckoutResponse:
    """Mint a hosted-form checkout session for a paid run.

    Validates: user owns the run, run is in 'pending' status. Inserts a
    payments row with status='pending' and the external_session_id returned
    by the processor. Frontend redirects to checkout_url.
    """
    if not await is_feature_enabled(pool, 'payments_enabled'):
        raise HTTPException(
            status_code=503,
            detail={'error': 'payments_disabled', 'code': 'payments_disabled'},
        )
    async with pool.acquire() as conn:
        run = await conn.fetchrow(
            '''
            SELECT id, user_id, tier, status, home_dispensary_id
            FROM comparison_runs
            WHERE id = $1
            ''',
            run_id,
        )
        if run is None or str(run['user_id']) != str(user['id']):
            # 404 not 403 — owner-only existence isolation (T-31-10)
            raise HTTPException(status_code=404, detail={'error': 'not_found'})
        if run['tier'] != 'paid' or run['status'] != 'pending':
            raise HTTPException(status_code=409, detail={'error': 'run_not_payable'})

        # Tier pricing: per-(user, home_dispensary) — the first time this
        # user pays for a comparison against this dispensary is the
        # MARKET_SCAN_FIRST_PAID_CENTS price; every subsequent paid run on
        # the same dispensary drops to MARKET_SCAN_RERUN_CENTS. Counts only
        # payments that actually captured (status='paid') so an abandoned
        # checkout doesn't burn the first-paid slot.
        prior_paid_runs = await conn.fetchval(
            '''
            SELECT count(*)
            FROM payments p
            JOIN comparison_runs r ON r.id = p.run_id
            WHERE p.user_id = $1::uuid
              AND p.status = 'paid'
              AND r.home_dispensary_id = $2
              AND r.id <> $3::uuid
            ''',
            user['id'], run['home_dispensary_id'], run_id,
        )

    is_first_paid = (prior_paid_runs or 0) == 0
    amount_cents = (
        MARKET_SCAN_FIRST_PAID_CENTS if is_first_paid else MARKET_SCAN_RERUN_CENTS
    )

    proc = _get_processor()
    # Match the existing compare.py PUBLIC_BASE_URL convention.
    base_url = os.environ.get('PUBLIC_BASE_URL', 'https://landraceops.com')
    session = await proc.create_checkout_session(
        amount_cents=amount_cents,
        currency='USD',
        metadata={'run_id': run_id, 'user_id': str(user['id'])},
        success_url=f'{base_url}/market-scan/processing/{run_id}?checkout=success',
        cancel_url=f'{base_url}/market-scan/processing/{run_id}?checkout=cancelled',
    )

    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                '''
                INSERT INTO payments (
                    user_id, run_id, processor, external_session_id,
                    amount_cents, currency, status
                )
                VALUES ($1::uuid, $2::uuid, $3, $4, $5, 'USD', 'pending')
                ''',
                user['id'], run_id, proc.name, session.external_session_id,
                amount_cents,
            )
            await conn.execute(
                '''
                UPDATE comparison_runs
                SET external_session_id = $1
                WHERE id = $2
                ''',
                session.external_session_id, run_id,
            )

    # Phase 33-10b: stripe_checkout_started event fires when the checkout
    # URL is minted (not when the run is created). The paired
    # stripe_checkout_completed event is defined in events/schema.yaml and
    # queried by /admin tools, but is NOT yet emitted at webhook time
    # (handle_payment_captured has no session_id, which emit_event_server
    # requires). See TODO in api/services/payments/handlers.py.
    # Note: event-type names retain "stripe_" prefix for Phase 36; rename
    # to payment_* deferred to Phase 37+ per spec section 1.
    from api.telemetry import emit_event_server

    # Best-effort — no landraceops_sid in this scope (background route),
    # so session_id=None causes emit_event_server to skip the write.
    # user_id is enough for /admin tracking.
    await emit_event_server(
        pool,
        'stripe_checkout_started',
        session_id=None,
        surface='compare',
        user_id=str(user['id']),
        properties={'run_id': run_id},
    )

    return CheckoutResponse(checkout_url=session.checkout_url)


# ---- Refund (relocated from admin.py) ------------------------------------


class RefundRequest(BaseModel):
    payment_id: str = Field(..., min_length=1)
    reason: str = Field(..., min_length=1, max_length=500)


class RefundResponse(BaseModel):
    success: bool
    external_refund_id: str | None = None
    error_code: str | None = None
    error_message: str | None = None


@router.post('/api/payments/authorize-net/refund', response_model=RefundResponse)
async def authorize_net_refund(
    body: RefundRequest,
    admin: AdminUser = Depends(require_admin),
    pool=Depends(get_pool),
) -> RefundResponse:
    """Admin-initiated refund. Looks up the payments row, calls the
    processor, surfaces RefundResult fields. The webhook eventually fires
    and flips payments.status='refunded' via handlers.handle_payment_refunded;
    we DO NOT pre-flip status here (avoid divergence)."""
    async with pool.acquire() as conn:
        payment = await conn.fetchrow(
            '''
            SELECT id, processor, external_payment_id, amount_cents, card_last4
            FROM payments WHERE id = $1::uuid
            ''',
            body.payment_id,
        )
    if payment is None:
        raise HTTPException(status_code=404, detail={'error': 'payment_not_found'})
    if not payment['external_payment_id']:
        raise HTTPException(status_code=409, detail={'error': 'payment_not_captured'})
    if not payment['card_last4']:
        # We never captured a last-4 (very old row, pre-Phase-36). Surface
        # to admin so they know this row needs manual handling.
        raise HTTPException(status_code=409, detail={'error': 'last4_missing'})

    proc = _get_processor()
    if proc.name != payment['processor']:
        raise HTTPException(
            status_code=409,
            detail={'error': f'processor_mismatch: row={payment["processor"]}, configured={proc.name}'},
        )

    result = await proc.refund(
        external_payment_id=payment['external_payment_id'],
        amount_cents=payment['amount_cents'],
        card_last4=payment['card_last4'],
        reason=body.reason,
    )
    return RefundResponse(
        success=result.success,
        external_refund_id=result.external_refund_id,
        error_code=result.error_code,
        error_message=result.error_message,
    )
