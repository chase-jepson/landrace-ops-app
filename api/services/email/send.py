"""Public email-send functions for paid-run lifecycle.

Pipeline wiring (current state, post Phase 36 + 32-uat):

  - send_run_completed: invoked by api.services.pipeline.executor at the end of
    a successful scoring pass.

Removed callers / functions (Phase 3.7 review H-1, H-3, M-4):

  - send_paid_run_queued (was called by the Phase 32-08 Stripe webhook). The
    Phase 36 Authorize.net handler does not call it; the function and its
    template were removed as dead code.
  - send_run_refunded (was called when the quality gate fired in 32-08). The
    quality gate was removed in 32-uat (executor.py:158-165) and no current
    pipeline path triggers a refund email; the function and its template
    were removed as dead code.

Each function:

  1. Loads the run row from comparison_runs (+ join to dispensaries where
     the template needs home_store_name).
  2. Renders the template.
  3. Sends via ResendClient.
  4. On success, appends a jsonb audit record to comparison_runs.emails_sent.

Failure posture (T-31-09-02):

  - ``EmailSendError`` is caught and logged. The function returns None.
  - The emails_sent UPDATE is skipped on failure — the audit log reflects
    reality, not attempts.
  - Email is nice-to-have, not transactional. A dead Resend API must not
    wedge run completion.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

from asyncpg import Pool

from api.services.email.resend_client import EmailSendError, ResendClient
from api.services.email.templates import (
    PUBLIC_BASE_URL,
    EmailTemplate,
    render_run_completed,
)


logger = logging.getLogger(__name__)


async def _load_run_context(pool: Pool, run_id: str) -> dict | None:
    """Load the fields every send_* function needs.

    Plan 32-01 schema reconciliation (Rule 1): comparison_runs does NOT have
    `email`, `overall_score`, or `top_competitor_name` columns. We derive:

      - email  → auth.users.email via cr.user_id
      - overall_score → comparison_runs.teaser_score
      - top_competitor → full_report_json.teaser.top_3_competitor_names[0]
      - home_store_name → dispensaries.name via cr.home_dispensary_id
    """
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            '''
            SELECT
              cr.id,
              cr.user_id,
              cr.teaser_score,
              cr.full_report_json,
              cr.emails_sent,
              u.email AS email,
              d.name  AS home_store_name
            FROM comparison_runs cr
            LEFT JOIN auth.users u ON u.id = cr.user_id
            LEFT JOIN dispensaries d ON d.id = cr.home_dispensary_id
            WHERE cr.id = $1::uuid
            ''',
            run_id,
        )
    if row is None:
        return None

    report = row['full_report_json']
    if isinstance(report, str):
        try:
            report = json.loads(report)
        except ValueError:
            report = {}
    elif report is None:
        report = {}

    top_names = (report.get('teaser') or {}).get('top_3_competitor_names') or []
    top_competitor = top_names[0] if top_names else '(unknown)'
    overall_score = float(row['teaser_score'] or 0.0)

    # PR 5.1 (#153): pull emails_sent so callers can short-circuit on
    # already-sent kinds. asyncpg returns jsonb as a str in older driver
    # versions, dict in newer; normalize to dict.
    emails_sent = row['emails_sent']
    if isinstance(emails_sent, str):
        try:
            emails_sent = json.loads(emails_sent)
        except ValueError:
            emails_sent = {}
    elif emails_sent is None:
        emails_sent = {}

    return {
        # 32-uat: asyncpg returns UUID objects for uuid columns. The template
        # renderers call html.escape() on this, which requires str. Cast here
        # so every downstream caller sees a plain string.
        'id': str(row['id']),
        'email': row['email'],
        'home_store_name': row['home_store_name'] or 'your store',
        'overall_score': overall_score,
        'top_competitor': top_competitor,
        'emails_sent': emails_sent,
    }


def _already_sent_kind(emails_sent, kind: str):
    """Issue #352: return the truthy 'already sent' marker for ``kind`` from
    either emails_sent shape, or None if not sent.

    Shapes seen in production:
      - dict keyed by kind: ``{'run_completed': {'ts': ..., 'message_id': ...}}``
        (written by _send_and_log).
      - list of markers: ``[{'kind': 'created', ...}, {'kind': 'run_completed', ...}]``
        (seeded by the run-create flow / read by the executor's session-id helper).

    Anything else (None, unexpected types) is treated as not-sent so the email
    still goes out rather than crashing.
    """
    if isinstance(emails_sent, dict):
        return emails_sent.get(kind)
    if isinstance(emails_sent, list):
        for entry in emails_sent:
            if not isinstance(entry, dict):
                continue
            # Two marker styles can coexist in the list: the create-flow
            # marker ({'kind': 'run_completed', ...}) and a dict-shaped
            # marker that got appended by _send_and_log's `||` onto a
            # list value ({'run_completed': {...}}). Recognize both so a
            # prior send is never missed (idempotency).
            if entry.get('kind') == kind:
                return entry
            if kind in entry:
                return entry[kind]
    return None


async def send_run_completed(pool: Pool, run_id: str) -> None:
    """Send the 'report ready' email after scoring finishes."""
    ctx = await _load_run_context(pool, run_id)
    if ctx is None:
        logger.warning(
            'send_run_completed: run not found', extra={'run_id': run_id},
        )
        return
    if not ctx['email']:
        logger.warning(
            'send_run_completed: no email for user', extra={'run_id': run_id},
        )
        return
    # PR 5.1 (#153): idempotency guard. If a previous attempt already
    # logged a run_completed send, do not send again. This protects the
    # backfill script and any future double-call (race) from the executor.
    # Issue #352: emails_sent has TWO shapes in the wild - a dict keyed by
    # kind ({run_completed: {...}}, written by _send_and_log) and a list of
    # markers ([{kind: 'created', ...}], seeded by the run-create flow).
    # _already_sent_kind tolerates both so a list-seeded row does not crash
    # the completion email with 'list object has no attribute get'.
    already_sent = _already_sent_kind(ctx.get('emails_sent'), 'run_completed')
    if already_sent:
        logger.info(
            'send_run_completed: already sent, skipping',
            extra={
                'run_id': run_id,
                'message_id': (
                    already_sent.get('message_id')
                    if isinstance(already_sent, dict) else None
                ),
            },
        )
        return
    tmpl = render_run_completed(
        run_id=ctx['id'],
        overall_score=ctx['overall_score'],
        top_competitor=ctx['top_competitor'],
        report_url=f'{PUBLIC_BASE_URL}/market-scan/report/{ctx["id"]}',
    )
    await _send_and_log(pool, run_id, 'run_completed', [ctx['email']], tmpl)


# ---------------------------------------------------------------------------
# Internal helper — the live sender funnels through here so the failure-
# swallowing + emails_sent jsonb append logic lives in exactly one place.
# ---------------------------------------------------------------------------

async def _send_and_log(
    pool: Pool,
    run_id: str,
    kind: str,
    to: list[str],
    tmpl: EmailTemplate,
) -> None:
    try:
        async with ResendClient() as client:
            message_id = await client.send(
                to=to,
                subject=tmpl.subject,
                html=tmpl.html,
                text=tmpl.text,
            )
    except EmailSendError as e:
        logger.error(
            'email_send_failed',
            extra={'run_id': run_id, 'kind': kind, 'err': str(e)},
        )
        # PR 5.2 / #154 — flip the alert_conditions_state flag so admin sees
        # the failure even if no user complains. Best-effort; never raise.
        try:
            await _bump_alert_email_send_failed(pool, run_id, kind, str(e))
        except Exception as alert_err:
            logger.error(
                'alert_state_bump_failed',
                extra={
                    'run_id': run_id, 'kind': kind, 'err': str(alert_err),
                },
            )
        return

    payload = {
        kind: {
            'ts': datetime.now(timezone.utc).isoformat(),
            'message_id': message_id,
        }
    }
    async with pool.acquire() as conn:
        await conn.execute(
            '''
            UPDATE comparison_runs
            SET emails_sent = coalesce(emails_sent, '{}'::jsonb) || $1::jsonb
            WHERE id = $2
            ''',
            json.dumps(payload),
            run_id,
        )
        # PR 5.2 / #154 — reset the alert when a send succeeds, so the
        # condition auto-clears on the next healthy delivery. Best-effort:
        # a failure here must not propagate (the email already went out).
        try:
            await conn.execute(
                '''
                UPDATE public.alert_conditions_state
                SET currently_firing = FALSE,
                    last_checked_at  = now()
                WHERE condition_key = 'email_send_failed'
                  AND currently_firing = TRUE;
                ''',
            )
        except Exception as alert_err:
            logger.error(
                'alert_state_reset_failed',
                extra={
                    'run_id': run_id, 'kind': kind, 'err': str(alert_err),
                },
            )


async def _bump_alert_email_send_failed(
    pool: Pool, run_id: str, kind: str, err: str,
) -> None:
    """Flip alert_conditions_state.email_send_failed -> firing.

    Resets to not-firing when the next successful send happens (handled in
    the success path of ``_send_and_log``).
    """
    payload = {'run_id': run_id, 'kind': kind, 'err': err[:500]}
    async with pool.acquire() as conn:
        await conn.execute(
            '''
            UPDATE public.alert_conditions_state
            SET currently_firing = TRUE,
                last_fired_at    = now(),
                last_checked_at  = now(),
                last_payload     = $1::jsonb
            WHERE condition_key = 'email_send_failed';
            ''',
            json.dumps(payload),
        )
