"""/api/compare/* HTTP surface (Plan 32-07).

This file is the operator-facing entrypoint for the competitive market
comparison flow:

  GET  /api/compare/home-search        — type-ahead home-store search (COMP-01)
  POST /api/compare/ingest/dispensary  — read the picked store's menu CSV
  POST /api/compare/runs               — create a comparison_runs row + enqueue
  GET  /api/compare/runs/{run_id}      — poll run status (RLS-gated)
  GET  /api/compare/runs/{run_id}/report — full report (RLS-gated, payment-gated)

Security posture:
  - Every SQL statement uses asyncpg positional params ($1, $2, ...). No
    f-string SQL, no format-string SQL (T-31-02).
  - Runs endpoints filter `WHERE user_id = $X` on every SELECT and return
    404 (not 403) for other-user access to block existence enumeration
    (T-31-06).
  - POST /api/compare/runs is gated for non-admins by enforce_free_tier_entry:
    email check, 30-day per-(email, home) re-entry, and a daily cap per IP.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import uuid
from dataclasses import asdict, replace
from datetime import datetime, timezone
from statistics import median
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response

from api.client_ip import client_ip
from api.auth import current_user, current_user_optional
from api.db import get_pool
from api.services.feature_flags import is_feature_enabled
from api.schemas.compare import (
    CreateRunRequest,
    CreateRunResponse,
    DimensionBreakdown,
    HomeSearchResult,
    HomeStoreInfo,
    IngestDispensaryRequest,
    IngestMenuResponse,
    ReportPayload,
    RunStatusResponse,
)
from api.services.free_tier_gate import enforce_free_tier_entry, record_free_tier_attempt
from api.services.menu_ingest.local_menu import MenuError, read_local_menu
from api.services.selection.home_search import search_home_dispensaries
from api.telemetry import emit_event_server

router = APIRouter()

# ---------------------------------------------------------------------------
# Constants + helpers
# ---------------------------------------------------------------------------

def _menu_to_jsonable(menu) -> dict:
    """Serialize a NormalizedMenu to a JSON-safe dict for jsonb storage."""
    d = asdict(menu)
    d['read_at'] = menu.read_at.isoformat()
    if menu.last_menu_update_at is not None:
        d['last_menu_update_at'] = menu.last_menu_update_at.isoformat()
    return d


def _rubric_version_str() -> str:
    # Lazy import so the router doesn't pay the git-sha subprocess cost at boot.
    from api.services.scoring.rubric_version import rubric_version
    return rubric_version()


# ---------------------------------------------------------------------------
# Route 1: home-store type-ahead search (COMP-01)
# ---------------------------------------------------------------------------


@router.get('/api/compare/home-search')
async def home_search(
    q: str = Query(default='', max_length=200),
    pool=Depends(get_pool),
) -> dict:
    """Type-ahead search for the operator's home dispensary.

    TODO(32-11): wrap with slowapi limiter at 30 req/min/IP once slowapi is
    wired into the app. For now the service layer + empty-query short-circuit
    are the only protection against accidental abuse.
    """
    results = await search_home_dispensaries(pool, q, limit=10)
    payload = [
        HomeSearchResult(
            id=r.id,
            name=r.name,
            city=r.city,
            state=r.state,
            latitude=r.latitude,
            longitude=r.longitude,
        ).model_dump()
        for r in results
    ]
    return {'results': payload}


# ---------------------------------------------------------------------------
# Route 2: dispensary id → menu (typeahead-driven flow)
# ---------------------------------------------------------------------------


@router.post('/api/compare/ingest/dispensary', response_model=IngestMenuResponse)
async def ingest_dispensary(
    body: IngestDispensaryRequest,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> IngestMenuResponse:
    """Read the menu of the dispensary the user picked from the typeahead.

    The store's menu_url points to a CSV file in the menus folder. The menu is
    kept for one hour as a csv_parses row, and POST /runs uses it by parse_id.
    """
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            '''
            SELECT id, menu_url
            FROM dispensaries
            WHERE id = $1
            ''',
            body.dispensary_id,
        )
    if row is None:
        raise HTTPException(
            404, {'error': 'dispensary_not_found', 'code': 'dispensary_not_found'},
        )
    url = row['menu_url']
    if not url:
        raise HTTPException(
            422,
            {'error': 'no_menu_url_on_file', 'code': 'no_menu_url'},
        )
    try:
        menu = await asyncio.to_thread(read_local_menu, url)
    except MenuError as e:
        raise HTTPException(
            422, {'error': 'menu_unreadable', 'code': 'ingest_failed', 'message': str(e)},
        ) from e

    menu = replace(menu, dispensary_id=f'home:{user["id"]}')
    parse_id = str(uuid.uuid4())
    async with pool.acquire() as conn:
        await conn.execute(
            '''
            INSERT INTO csv_parses (id, user_id, menu_json, expires_at)
            VALUES ($1, $2, $3::jsonb, now() + interval '1 hour')
            ''',
            parse_id,
            user['id'],
            json.dumps(_menu_to_jsonable(menu)),
        )
    return IngestMenuResponse(parse_id=parse_id, product_count=len(menu.products))


# ---------------------------------------------------------------------------
# Run routes (POST create, GET status, GET report) — Task 2
# ---------------------------------------------------------------------------


@router.post('/api/compare/runs', response_model=CreateRunResponse)
async def create_run(
    body: CreateRunRequest,
    request: Request,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> CreateRunResponse:
    """Create a comparison_runs row and kick off the pipeline.

    Market Scan is free (2026-06-17): every run is enqueued immediately and
    served in full. There is no paid branch and no Stripe Checkout. The legacy
    D-33 swap guard (paid in-flight runs) is now inert since no run is paid; it
    is retained as a harmless no-op rather than touched.

    Free-tier gate for non-admins: email MX, a 30-day re-entry check per
    (email, home), and a daily cap per IP.
    "Free" is not "ungated" - this protects against abuse.

    The `disable_paid_runs` feature flag remains as a global kill-switch: when
    set, run creation returns 503.
    """
    # kill-switch check.
    if await is_feature_enabled(pool, 'disable_paid_runs'):
        raise HTTPException(
            503,
            {
                'error': 'paid_runs_disabled',
                'code': 'feature_disabled',
                'message': 'Comparison runs are temporarily disabled.',
            },
        )

    async with pool.acquire() as conn:
        # 1. D-33 home-store swap guard — BEFORE touching parse state so a
        #    blocked request leaves no side effects.
        in_flight = await conn.fetchrow(
            '''
            SELECT id, home_dispensary_id
            FROM comparison_runs
            WHERE user_id = $1
              AND tier = 'paid'
              AND status IN ('pending', 'paid', 'reading', 'scoring')
              AND home_dispensary_id <> $2
            LIMIT 1
            ''',
            user['id'], body.home_dispensary_id,
        )
        if in_flight is not None:
            raise HTTPException(409, {
                'error': 'home_store_swap_blocked',
                'code': 'home_store_swap_blocked',
                'in_flight_run_id': str(in_flight['id']),
                'in_flight_home_dispensary_id': str(in_flight['home_dispensary_id']),
            })

        # 2. Validate parse_id belongs to this user + is unexpired.
        parse = await conn.fetchrow(
            '''
            SELECT id, menu_json, expires_at
            FROM csv_parses
            WHERE id = $1 AND user_id = $2
            ''',
            body.parse_id, user['id'],
        )
        if parse is None:
            raise HTTPException(
                400, {'error': 'parse_not_found', 'code': 'invalid_parse_id'},
            )
        expires_at = parse['expires_at']
        if expires_at is not None and expires_at < datetime.now(timezone.utc):
            raise HTTPException(
                400, {'error': 'parse_expired', 'code': 'invalid_parse_id'},
            )

        # 3. Market Scan is free (2026-06-17): every run is enqueued immediately
        # and served in full. There is no paid branch and no Stripe handoff, so
        # every run is "free-teaser-eligible". The anti-abuse gate below still
        # runs for non-admins - "free" is not "ungated". Admins skip the gate.
        is_admin = user.get('user_role') == 'admin'
        is_free_teaser_eligible = True

        # 4. Free-tier gate: email MX, then 30-day re-entry, then the daily IP cap.
        #    Admins skip it.
        if is_free_teaser_eligible and not is_admin:
            normalized_email, ip_hash = await enforce_free_tier_entry(
                conn=conn,
                email=body.email,
                home_dispensary_id=body.home_dispensary_id,
                remote_ip=client_ip(request),
            )
        else:
            normalized_email = body.email.lower()
            ip_hash = None

        # 5. Insert the run. Every run is enqueued and served in full now, so
        # status/tier land on the historical free-teaser values ('paid' label
        # per Plan 32-07 - cosmetic now that nothing gates on tier).
        run_id = str(uuid.uuid4())
        initial_status = 'paid'
        initial_tier = 'paid'
        menu_json_val = parse['menu_json']
        # FakePool returns whatever we stashed; real asyncpg returns jsonb as
        # python objects OR strings depending on codec. Normalize to a JSON
        # string for the full_report_json column.
        if isinstance(menu_json_val, (dict, list)):
            menu_json_val = json.dumps(menu_json_val)
        elif menu_json_val is None:
            menu_json_val = json.dumps({})

        # Phase 33-10: stash the analytics session_id alongside the created
        # marker so the background pipeline can stitch run_completed events
        # back to the same browser session. emails_sent is the existing
        # metadata bag (jsonb append-only) per Plan 32-09; we reuse it here
        # rather than adding a column for a single string.
        landraceops_sid = request.cookies.get('landraceops_sid')
        created_marker: dict[str, Any] = {'kind': 'created', 'email': normalized_email}
        if landraceops_sid:
            created_marker['session_id'] = landraceops_sid

        # One transaction for the run and its free-tier record, so a run always
        # counts toward the limits.
        async with conn.transaction():
            await conn.execute(
                '''
                INSERT INTO comparison_runs
                  (id, user_id, home_dispensary_id, status, tier,
                   menu_source_type, rubric_version,
                   home_menu_seed, full_report_json,
                   emails_sent, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb,
                        $10::jsonb, now())
                ''',
                run_id,
                user['id'],
                body.home_dispensary_id,
                initial_status,
                initial_tier,
                'csv',
                _rubric_version_str(),
                # Issue #277: pre-scoring home menu lives in its own column
                # so persist_results doesn't clobber it. full_report_json
                # starts empty and gets filled with the scored report blob
                # after the pipeline runs.
                menu_json_val,
                json.dumps({}),
                json.dumps([created_marker]),
            )

            # 6. Record free-tier attempt INSIDE the same tx — if the run
            #    INSERT fails the attempt row rolls back too. Idempotent
            #    via ON CONFLICT DO NOTHING so concurrent retries stay
            #    safe. Admin runs skip this — the bookkeeping table is
            #    only there to drive the 30-day per-email cooldown for
            #    non-admin free-teaser users.
            if is_free_teaser_eligible and not is_admin:
                await record_free_tier_attempt(
                    conn=conn,
                    email=normalized_email,
                    home_dispensary_id=body.home_dispensary_id,
                    run_id=run_id,
                    ip_hash=ip_hash,
                )

    # 5b. Phase 33-10: emit run_started AFTER the row lands so failures don't
    # write events without a corresponding run. Best-effort; the helper
    # swallows any DB errors itself.
    await emit_event_server(
        pool,
        'run_started',
        session_id=landraceops_sid,
        surface='compare',
        user_id=user['id'],
        properties={'run_id': run_id, 'tier': initial_tier},
    )

    # 7. Enqueue every run immediately - Market Scan is free, no Stripe handoff.
    from api.services.queue.tasks import run_comparison
    # procrastinate task interface: prefer defer_async if present, else defer
    defer = getattr(run_comparison, 'defer_async', None) or run_comparison.defer
    await defer(run_id=run_id)
    return CreateRunResponse(
        run_id=run_id, status='paid', checkout_url=None,
    )


@router.get('/api/compare/runs/{run_id}', response_model=RunStatusResponse)
async def get_run(
    run_id: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> RunStatusResponse:
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            '''
            SELECT id, status, tier, competitors_read, competitors_total,
                   teaser_score, full_report_json
            FROM comparison_runs
            WHERE id = $1 AND user_id = $2
            ''',
            run_id, user['id'],
        )
    if row is None:
        raise HTTPException(
            404, {'error': 'run_not_found', 'code': 'not_found'},
        )

    is_paid = row['tier'] == 'paid'
    # Teaser payload — free-tier runs or still-completing runs surface the
    # single-number teaser + top-3 competitor names sourced from the report
    # json when available. Locked dim count is fixed at 8 (see scoring
    # dimensions list in migration/phase31_comparison.sql).
    teaser: dict | None = None
    full_report = row['full_report_json']
    if isinstance(full_report, str):
        try:
            full_report = json.loads(full_report)
        except ValueError:
            full_report = None
    if row['teaser_score'] is not None or (
        full_report and isinstance(full_report, dict) and full_report.get('teaser')
    ):
        teaser_from_report = (
            full_report.get('teaser') if isinstance(full_report, dict) else None
        )
        teaser = teaser_from_report or {
            'overall_score': float(row['teaser_score']) if row['teaser_score'] is not None else None,
            'top_3_competitor_names': [],
            'locked_dim_count': 8,
        }
    report_url = (
        f'/api/compare/runs/{run_id}/report' if row['status'] == 'completed' else None
    )
    return RunStatusResponse(
        run_id=str(row['id']),
        status=row['status'],
        step=None,  # Plan 32-10 fills this in when the pipeline stamps step markers
        competitors_completed=row['competitors_read'] or 0,
        total_competitors=row['competitors_total'] or 0,
        eta_seconds=None,
        is_paid=is_paid,
        teaser=teaser,
        report_url=report_url,
    )


async def _load_run_row(run_id: str, *, user_id: str | None, pool) -> dict:
    """Fetch a comparison_run + dispensary join row by id.

    When ``user_id`` is provided, scope the lookup to that user (used by
    the auth'd report endpoint). When ``user_id`` is None, skip the
    ownership check — the caller is responsible for proving authorization
    some other way (e.g. a signed render token verified at the route).
    """
    async with pool.acquire() as conn:
        if user_id is not None:
            return await conn.fetchrow(
                '''
                SELECT r.id, r.status, r.tier, r.rubric_version, r.full_report_json,
                       r.completed_at, r.created_at, r.home_dispensary_id,
                       d.name AS home_name, d.city AS home_city, d.state AS home_state
                FROM comparison_runs r
                LEFT JOIN dispensaries d ON d.id = r.home_dispensary_id
                WHERE r.id = $1 AND r.user_id = $2
                ''',
                run_id, user_id,
            )
        return await conn.fetchrow(
            '''
            SELECT r.id, r.status, r.tier, r.rubric_version, r.full_report_json,
                   r.completed_at, r.created_at, r.home_dispensary_id,
                   r.pdf_url,
                   d.name AS home_name, d.city AS home_city, d.state AS home_state
            FROM comparison_runs r
            LEFT JOIN dispensaries d ON d.id = r.home_dispensary_id
            WHERE r.id = $1
            ''',
            run_id,
        )


def _row_to_report_payload(row: dict) -> ReportPayload:
    """Turn a comparison_runs+dispensaries row into the ReportPayload contract."""
    report_json = row['full_report_json']
    if isinstance(report_json, str):
        try:
            report_json = json.loads(report_json)
        except ValueError:
            report_json = {}
    if not isinstance(report_json, dict):
        report_json = {}
    completed_at = row['completed_at']
    completed_at_str = completed_at.isoformat() if completed_at else ''
    created_at = row['created_at']
    created_at_str = created_at.isoformat() if created_at else ''
    dims_raw = report_json.get('dimensions', [])
    # Pipeline (api/services/pipeline/executor.py) persists dimensions with
    # `normalized_score` but the DimensionBreakdown schema exposes `score`.
    # Map at read time so the persisted contract doesn't need a backfill.
    dims = [
        DimensionBreakdown(
            dimension=d['dimension'],
            score=float(d.get('normalized_score', d.get('score', 0.0))),
            weight=float(d.get('weight', 0.0)),
            evidence=d.get('evidence', {}),
            cohort_median=(
                float(d['cohort_median']) if d.get('cohort_median') is not None else None
            ),
            top_performer=d.get('top_performer') if isinstance(d.get('top_performer'), dict) else None,
        )
        for d in dims_raw
    ]
    leaderboard = list(report_json.get('leaderboard', []))
    # Backward-compat: `improvements` is the Phase 32 FE contract; fall back to
    # the legacy `improvement_cards` key on older runs.
    improvements = list(
        report_json.get('improvements')
        or report_json.get('improvement_cards')
        or []
    )
    home_store = HomeStoreInfo(
        id=str(row['home_dispensary_id'] or ''),
        name=row['home_name'] or 'Your store',
        city=row['home_city'] or '',
        state=row['home_state'] or '',
    )
    # Compute rank + cohort_median from per-competitor scores landed by the
    # cohort-scoring engine (issue #50). Home rank is "1 + #competitors with
    # higher overall_score." cohort_median is computed across all rows that
    # carry an overall_score. Older runs without these will still get rank=1
    # and cohort_median=0.0 - no regression on legacy reports.
    #
    # PR 3.5 (closes #211): switched from `sorted_scores[len(...) // 2]`
    # (which returned the upper-middle value on even-length lists) to
    # statistics.median, which correctly averages the two middle values
    # for even N. Matches what every other cohort_median calc in the
    # codebase (extras.py, scoring/extras.py) already uses.
    home_overall = float(report_json.get('overall_score', 0.0))
    competitor_scores = [
        float(lb_row['overall_score'])
        for lb_row in leaderboard
        if isinstance(lb_row, dict) and isinstance(lb_row.get('overall_score'), (int, float))
    ]
    if competitor_scores:
        rank = 1 + sum(1 for s in competitor_scores if s > home_overall)
        cohort_median = float(median(competitor_scores))
    else:
        rank = 1
        cohort_median = 0.0

    return ReportPayload(
        run_id=str(row['id']),
        run_status=row['status'] or 'completed',
        tier=row['tier'] or 'free',
        rubric_version=row['rubric_version'] or '',
        created_at=created_at_str,
        completed_at=completed_at_str,
        home_store=home_store,
        overall_score=home_overall,
        cohort_median=cohort_median,
        rank=rank,
        cohort_size=len(leaderboard),
        leaderboard=leaderboard,
        dimensions=dims,
        improvements=improvements,
        home_summary=report_json.get('home_summary', {}) if isinstance(report_json.get('home_summary'), dict) else {},
        cohort_summary=report_json.get('cohort_summary', {}) if isinstance(report_json.get('cohort_summary'), dict) else {},
        headline_insights=report_json.get('headline_insights', []) if isinstance(report_json.get('headline_insights'), list) else [],
        assortment_coverage=report_json.get('assortment_coverage', []) if isinstance(report_json.get('assortment_coverage'), list) else [],
        extras=report_json.get('extras', {}) if isinstance(report_json.get('extras'), dict) else {},
        market_context=(
            report_json.get('market_context', {})
            if isinstance(report_json.get('market_context'), dict) else {}
        ),
        positioning_chassis=(
            report_json.get('positioning_chassis', {})
            if isinstance(report_json.get('positioning_chassis'), dict) else {}
        ),
        bench_absorption_note=(
            report_json.get('bench_absorption_note')
            if isinstance(report_json.get('bench_absorption_note'), str) else None
        ),
        effort_hours_total=(
            int(report_json.get('effort_hours_total'))
            if isinstance(report_json.get('effort_hours_total'), (int, float)) else 0
        ),
        # PR 5.5 (#254): pass through the buying-calendar context blob
        # exactly as persisted. None on legacy reports that predate the
        # field; the FE component returns null when the dict is empty.
        calendar_context=(
            report_json.get('calendar_context')
            if isinstance(report_json.get('calendar_context'), dict) else None
        ),
        pdf_url=row['pdf_url'] if 'pdf_url' in row.keys() else None,
        # Issue #285: pass through the empty-menu sentinel so the FE can
        # branch off the scored UI when the home menu doesn't have
        # enough SKUs to score meaningfully.
        menu_status=(
            report_json.get('menu_status')
            if isinstance(report_json.get('menu_status'), str) else None
        ),
        home_product_count=(
            int(report_json.get('home_product_count'))
            if isinstance(report_json.get('home_product_count'), (int, float)) else None
        ),
    )


@router.get('/api/compare/runs/{run_id}/report', response_model=ReportPayload)
async def get_report(
    run_id: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> ReportPayload:
    row = await _load_run_row(run_id, user_id=user['id'], pool=pool)
    if row is None:
        raise HTTPException(404, {'error': 'run_not_found', 'code': 'not_found'})
    if row['status'] not in ('completed', 'refunded'):
        raise HTTPException(409, {'error': 'run_not_complete', 'code': 'still_running'})
    # Market Scan is free (2026-06-17): no tier gate. Every completed run serves
    # its full stored report. The pipeline persists the full report_blob for all
    # runs regardless of tier, so there is no thin-payload risk.
    return _row_to_report_payload(row)


@router.get(
    '/api/compare/runs/{run_id}/report-by-token', response_model=ReportPayload,
)
async def get_report_by_token(
    run_id: str,
    token: str = Query(..., description='Short-lived signed render token (HMAC).'),
    pool=Depends(get_pool),
) -> ReportPayload:
    """Public-by-token report fetch used by the print-only render route.

    The Playwright PDF renderer loads a public Next.js page that has no
    Supabase session cookie; this endpoint accepts a short-lived HMAC
    token (minted by ``mint_token`` when an authorized user clicks
    Download Report) and returns the same payload as ``/report``. The
    token is run-id-bound and expires in 5 minutes, so it can't be
    re-used to read other reports.
    """
    from api.services.pdf.render_token import verify_token

    if not verify_token(token, run_id):
        raise HTTPException(401, {'error': 'invalid_or_expired_token', 'code': 'unauthorized'})
    row = await _load_run_row(run_id, user_id=None, pool=pool)
    if row is None:
        raise HTTPException(404, {'error': 'run_not_found', 'code': 'not_found'})
    if row['status'] not in ('completed', 'refunded'):
        raise HTTPException(409, {'error': 'run_not_complete', 'code': 'still_running'})
    # Market Scan is free (2026-06-17): no tier gate. See get_report above.
    return _row_to_report_payload(row)


@router.post('/api/compare/runs/{run_id}/pdf')
async def generate_pdf(
    run_id: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> dict:
    """Render the report to PDF, upload to R2, return a download URL.

    Synchronous for v1: Playwright launches a fresh browser per PDF, which
    takes 5-15s end-to-end on Railway. Acceptable for an interactive
    download click; revisit if operators batch-generate reports.
    """
    from api.services.pdf.render_token import mint_token
    from api.services.pdf.renderer import render_report_pdf
    from api.services.r2.client import put_object

    row = await _load_run_row(run_id, user_id=user['id'], pool=pool)
    if row is None:
        raise HTTPException(404, {'error': 'run_not_found', 'code': 'not_found'})
    if row['status'] not in ('completed', 'refunded'):
        raise HTTPException(409, {'error': 'run_not_complete', 'code': 'still_running'})
    # Market Scan is free (2026-06-17): no tier gate on PDF generation either.

    token = mint_token(run_id)
    try:
        pdf_bytes = await render_report_pdf(run_id, token)
    except Exception as exc:  # noqa: BLE001
        logging.getLogger(__name__).exception(
            'pdf_render_failed run_id=%s', run_id,
        )
        raise HTTPException(
            500,
            {'error': 'pdf_render_failed', 'code': 'render_error', 'detail': str(exc)},
        ) from exc

    slug = (row['home_name'] or 'report').lower().replace(' ', '-')
    slug = ''.join(ch for ch in slug if ch.isalnum() or ch == '-').strip('-') or 'report'
    completed_at = row['completed_at'] or datetime.now(timezone.utc)
    date_part = completed_at.strftime('%Y-%m-%d')
    filename = f'{slug}-{date_part}.pdf'
    key = f'market-scan-pdfs/{run_id}/{filename}'

    bucket = os.environ.get('PDF_R2_BUCKET') or os.environ.get('R2_BUCKET_NAME')
    try:
        await put_object(
            key, pdf_bytes, content_type='application/pdf', bucket=bucket,
            # Force browser to download instead of inlining. The <a download>
            # attribute alone is cross-origin-ignored on R2 public URLs;
            # Content-Disposition is what actually triggers the save dialog.
            content_disposition=f'attachment; filename="{filename}"',
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            500,
            {'error': 'pdf_upload_failed', 'code': 'upload_error', 'detail': str(exc)},
        ) from exc

    public_base = os.environ.get('PDF_PUBLIC_BASE_URL', '').rstrip('/')
    download_url = f'{public_base}/{key}' if public_base else key

    # Persist on the run so future Download Report clicks resolve to
    # the cached URL instantly (also backfills old runs created before
    # the eager-render task started enqueueing).
    try:
        async with pool.acquire() as conn:
            await conn.execute(
                '''
                update comparison_runs
                set pdf_url = $2, pdf_generated_at = now()
                where id = $1
                ''',
                run_id, download_url,
            )
    except Exception:  # noqa: BLE001 — log + continue, the download still works
        logging.getLogger(__name__).exception(
            'pdf endpoint: failed to persist pdf_url run_id=%s', run_id,
        )

    return {
        'download_url': download_url,
        'filename': f'{slug}-{date_part}.pdf',
        'size_bytes': len(pdf_bytes),
    }



@router.get('/api/compare/runs/{run_id}/improvements/{card_index}/csv')
async def export_improvement_csv(
    run_id: str,
    card_index: int,
    token: str | None = Query(
        default=None,
        description='Optional HMAC render token (5-min TTL). Bypasses session auth.',
    ),
    user: dict | None = Depends(current_user_optional),
    pool=Depends(get_pool),
) -> Response:
    """CSV of products affected by a specific improvement card (#130).

    The improvement card is identified by its index in the persisted
    ``improvement_cards`` list (stable per-run). Returns 404 when the
    card describes an aggregate / strategic action that can't be
    reduced to a per-SKU list.

    Auth model: accepts EITHER a valid Supabase session OR a valid
    HMAC render token (same shape as ``/report-by-token``). The token
    path has no per-user ownership check. The
    payment-required + run-not-complete gates still apply on both
    paths.
    """
    from api.services.pdf.render_token import verify_token
    from api.services.scoring.csv_export import (
        filter_affected,
        gap_kind_for_card,
        render_csv,
    )

    if token is not None:
        if not verify_token(token, run_id):
            raise HTTPException(
                401,
                {'error': 'invalid_or_expired_token', 'code': 'unauthorized'},
            )
        row = await _load_run_row(run_id, user_id=None, pool=pool)
    elif user is not None:
        row = await _load_run_row(run_id, user_id=user['id'], pool=pool)
    else:
        raise HTTPException(
            401,
            {'error': 'auth_required', 'code': 'unauthorized'},
        )
    if row is None:
        raise HTTPException(404, {'error': 'run_not_found', 'code': 'not_found'})
    if row['status'] not in ('completed', 'refunded'):
        raise HTTPException(409, {'error': 'run_not_complete', 'code': 'still_running'})
    # Market Scan is free (2026-06-17): no tier gate on improvement-card CSV export.

    report_json = row['full_report_json']
    if isinstance(report_json, str):
        try:
            report_json = json.loads(report_json)
        except ValueError:
            report_json = {}
    if not isinstance(report_json, dict):
        report_json = {}

    cards = (
        report_json.get('improvements')
        or report_json.get('improvement_cards')
        or []
    )
    if card_index < 0 or card_index >= len(cards):
        raise HTTPException(
            404, {'error': 'card_not_found', 'code': 'not_found'},
        )
    card = cards[card_index]
    gap_kind = gap_kind_for_card(card)
    if gap_kind is None:
        raise HTTPException(
            404,
            {'error': 'card_not_exportable', 'code': 'no_csv_available'},
        )

    products = report_json.get('home_products') or []
    if not isinstance(products, list):
        products = []
    affected = filter_affected(products, gap_kind)
    # Issue #294: an action card promising "Full list of N SKUs in the CSV"
    # while the CSV exporter resolves to zero rows wrecks operator trust.
    # Refuse to serve an empty file. The FE will get a structured 404 with
    # code 'empty_csv' so it can hide the Download CSV button and surface a
    # diagnostic message instead of handing the operator a header-only file.
    if not affected:
        raise HTTPException(
            404,
            {
                'error': 'csv_empty_for_card',
                'code': 'empty_csv',
                'gap_kind': gap_kind,
            },
        )
    # Issue #336: when the card declares a scoped_count (top-N week-1
    # target), truncate the CSV to that subset so the download matches
    # what the operator is actually planning to ship. The full catalog
    # gap stays on backlog_count for context. Ordering is stable -
    # filter_affected preserves the source product list order, so the
    # truncation is deterministic across re-runs.
    scoped = card.get('scoped_count') if isinstance(card, dict) else None
    if isinstance(scoped, int) and scoped > 0:
        affected = affected[:scoped]
    csv_bytes = render_csv(affected, gap_kind=gap_kind)

    safe_dim = gap_kind.replace(':', '-')
    filename = f'market-scan-{safe_dim}-{run_id[:8]}.csv'
    return Response(
        content=csv_bytes,
        media_type='text/csv',
        headers={
            'Content-Disposition': f'attachment; filename=\"{filename}\"',
        },
    )
