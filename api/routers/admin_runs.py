"""/api/admin/runs/* admin surface routes (Plan 32-15, D-38, COMP-05).

Three endpoints + `require_admin` gate:

  GET  /api/admin/runs                              — paginated run list
  POST /api/admin/runs/{run_id}/requeue             — flip to 'pending' + defer
  POST /api/admin/runs/{run_id}/refund              — delegates to api.services.payments.factory.get_processor

Security (T-31-05 / Plan 33-09):
  - Every route guards with `api.auth.require_admin`, which checks the
    JWT `user_role` claim and falls back to a `user_profiles.role` DB
    lookup. Non-admins return 403 with {code: 'admin_only'}.
  - The previous module-local `require_admin` was deleted in review
    M-8 (api/01) — two functions with the same name and divergent shapes
    (dict vs. AdminUser) was a bug-vector even though every callsite
    ignored the return value.
  - All SQL uses asyncpg positional params. Path `run_id` is forced
    through `$1::uuid` cast — malformed UUIDs raise a 500 from asyncpg
    (acceptable for an admin-only surface).
"""
from __future__ import annotations

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query

from api.auth import AdminUser, require_admin
from api.db import get_pool
from api.services.queue.tasks import run_comparison

router = APIRouter()

_MAX_PAGE_SIZE = 100

# comparison_runs.status CHECK constraint values, mirrored here so we can
# reject bogus query input early with a 422 instead of letting a junk
# string slip into the SQL params and silently return zero rows.
_VALID_RUN_STATUSES = frozenset({
    'pending',
    'paid',
    'reading',
    'scoring',
    'completed',
    'failed',
    'refunded',
})


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


async def _refund_run(pool, run_id: str, reason: str) -> None:
    """Phase 36: in-process refund trigger for admin run actions.

    Looks up the paid payment row for the run, then calls the configured
    processor (currently Authorize.net) via factory.get_processor().
    """
    from api.services.payments.factory import get_processor

    async with pool.acquire() as conn:
        payment = await conn.fetchrow(
            '''
            SELECT id, processor, external_payment_id, amount_cents, card_last4
            FROM payments
            WHERE run_id = $1
              AND status IN ('paid', 'pending')
            ORDER BY created_at DESC
            LIMIT 1
            ''',
            run_id,
        )
    if payment is None or not payment['external_payment_id']:
        raise LookupError(f'no_payment_for_run: {run_id}')
    proc = get_processor()
    result = await proc.refund(
        external_payment_id=payment['external_payment_id'],
        amount_cents=payment['amount_cents'],
        card_last4=payment['card_last4'] or '',
        reason=reason,
    )
    if not result.success:
        raise RuntimeError(
            f'refund_failed: {result.error_code} {result.error_message}'
        )
_DEFAULT_PAGE_SIZE = 25


# ---------------------------------------------------------------------------
# GET /api/admin/runs
# ---------------------------------------------------------------------------


@router.get('/api/admin/runs')
async def list_runs(
    page: int = 1,
    page_size: int = _DEFAULT_PAGE_SIZE,
    status: str | None = Query(None),
    _admin: AdminUser = Depends(require_admin),
    pool: asyncpg.Pool = Depends(get_pool),
) -> dict:
    """Return a paginated list of comparison_runs with joined context.

    Joins:
      - auth.users for owner_email
      - dispensaries for home_store_name + city
      - payments (LATERAL, most recent) for paid amount

    cost_cents derives from the most recent payments.amount_cents
    (NULL → 0 for free-tier runs).

    Wave 14: ``?status=...`` filters the list to a single status from
    the comparison_runs CHECK set. The total count narrows accordingly
    so the pager doesn't claim there are 5,000 rows when the filtered
    set is 12. Bad statuses return 422 (test-coverage M-7 b).
    """
    page = max(1, page)
    page_size = min(_MAX_PAGE_SIZE, max(1, page_size))
    offset = (page - 1) * page_size

    if status is not None and status not in _VALID_RUN_STATUSES:
        raise HTTPException(
            status_code=422,
            detail={
                'error': 'invalid_status',
                'allowed': sorted(_VALID_RUN_STATUSES),
            },
        )

    where_sql = ''
    list_args: list[object] = [page_size, offset]
    count_args: list[object] = []
    if status is not None:
        # $3 in the list query, $1 in the count query — different param
        # numbering because the LIMIT/OFFSET come first in the list.
        where_sql = 'WHERE r.status = $3'
        list_args.append(status)
        count_args.append(status)

    async with pool.acquire() as conn:
        rows = await conn.fetch(
            f'''
            SELECT
              r.id AS run_id,
              r.status,
              r.tier,
              r.created_at,
              r.started_at,
              r.completed_at,
              r.competitors_read,
              r.competitors_total,
              u.email AS owner_email,
              d.name AS home_store_name,
              d.city AS home_store_city,
              sp.amount_cents AS paid_amount_cents
            FROM comparison_runs r
            LEFT JOIN auth.users u ON u.id = r.user_id
            LEFT JOIN dispensaries d ON d.id = r.home_dispensary_id
            LEFT JOIN LATERAL (
              SELECT amount_cents FROM payments
              WHERE run_id = r.id
              ORDER BY created_at DESC LIMIT 1
            ) sp ON true
            {where_sql}
            ORDER BY r.created_at DESC
            LIMIT $1 OFFSET $2
            ''',
            *list_args,
        )
        if status is not None:
            total = await conn.fetchval(
                'SELECT count(*) FROM comparison_runs WHERE status = $1',
                *count_args,
            )
        else:
            total = await conn.fetchval('SELECT count(*) FROM comparison_runs')

    return {
        'runs': [
            {
                'run_id': str(r['run_id']),
                'status': r['status'],
                'tier': r['tier'],
                'created_at': r['created_at'].isoformat() if r['created_at'] else None,
                'started_at': r['started_at'].isoformat() if r['started_at'] else None,
                'completed_at': r['completed_at'].isoformat() if r['completed_at'] else None,
                'competitors_read': r['competitors_read'] or 0,
                'competitors_total': r['competitors_total'] or 0,
                'owner_email': r['owner_email'],
                'home_store_name': r['home_store_name'],
                'home_store_city': r['home_store_city'],
                'cost_cents': r['paid_amount_cents'] or 0,
            }
            for r in rows
        ],
        'total': total or 0,
        'page': page,
        'page_size': page_size,
    }


# ---------------------------------------------------------------------------
# POST /api/admin/runs/{run_id}/requeue
# ---------------------------------------------------------------------------


@router.post('/api/admin/runs/{run_id}/requeue')
async def requeue_run(
    run_id: str,
    _admin: AdminUser = Depends(require_admin),
    pool: asyncpg.Pool = Depends(get_pool),
) -> dict:
    """Flip status to 'pending' + enqueue run_comparison task.

    409 on runs already processing (prevents double-enqueue). UI-SPEC line
    170: destructive inline-confirm pattern (no modal).
    """
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            'SELECT status FROM comparison_runs WHERE id = $1::uuid',
            run_id,
        )
        if row is None:
            raise HTTPException(
                status_code=404,
                detail={'error': 'run_not_found', 'code': 'run_not_found'},
            )
        if row['status'] in ('reading', 'scoring'):
            raise HTTPException(
                status_code=409,
                detail={
                    'error': 'run_active',
                    'code': 'run_active',
                    'message': 'Run is actively processing; wait for it to finish or fail before requeuing.',
                },
            )
        await conn.execute(
            '''
            UPDATE comparison_runs
               SET status = 'pending',
                   error_code = NULL,
                   error_message = NULL
             WHERE id = $1::uuid
            ''',
            run_id,
        )
    # Use defer_async if available, fall back to defer (matches compare.py pattern).
    defer = getattr(run_comparison, 'defer_async', None) or run_comparison.defer
    await defer(run_id=run_id)
    return {'requeued': True, 'run_id': run_id}


# ---------------------------------------------------------------------------
# POST /api/admin/runs/{run_id}/refund
# ---------------------------------------------------------------------------


@router.post('/api/admin/runs/{run_id}/refund')
async def refund_run(
    run_id: str,
    _admin: AdminUser = Depends(require_admin),
    pool: asyncpg.Pool = Depends(get_pool),
) -> dict:
    """Delegate to Plan 32-08's trigger_refund with admin_manual_refund reason.

    D-28 preserves charge.refunded webhook as source of truth for status
    transition — this endpoint issues the refund request only; the UI
    should tell the admin "status will update when webhook fires."
    """
    async with pool.acquire() as conn:
        has_payment = await conn.fetchval(
            'SELECT 1 FROM payments WHERE run_id = $1::uuid LIMIT 1',
            run_id,
        )
    if not has_payment:
        raise HTTPException(
            status_code=400,
            detail={
                'error': 'not_refundable',
                'code': 'not_refundable',
                'message': 'Free-tier runs cannot be refunded.',
            },
        )
    try:
        await _refund_run(pool, run_id, 'admin_manual_refund')
    except LookupError as exc:
        # Payment row existed but no succeeded/pending stripe_payment_intent —
        # surface as 404 (stale state) rather than 500.
        raise HTTPException(
            status_code=404,
            detail={
                'error': 'no_payment_for_run',
                'code': 'no_payment_for_run',
                'message': str(exc),
            },
        ) from exc
    return {'refund_triggered': True, 'run_id': run_id}
