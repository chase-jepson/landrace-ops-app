"""Admin read-side router (Plan 33-09, ADMIN-02/05/06/10).

Five endpoints under ``/api/admin``:

  GET /kpis    — KPIResponse with the 8 dashboard counters (SC #2)
  GET /events  — Paginated[EventOut]; cursor + search + filters
  GET /errors  — Paginated[ErrorOut]; cursor + search + level filter
  GET /audit   — Paginated[AuditOut]; cursor + search + actor filter
  GET /users   — Paginated[UserOut]; joins user_profiles to auth.users

Plus two endpoints added by Plan 33-16 to support per-tool sub-pages and
the user 360 view:

  GET /tools                       — per-tool KPIs + recent activity table
  GET /users/{user_id}/timeline    — full 360 view (profile + runs +
                                     lessons + payments +
                                     last 50 events)

Auth: every route depends on ``api.auth.require_admin`` which performs the
two-tier admin check (JWT user_role claim → DB fallback).

Security model:
  - The Railway FastAPI process connects via ``SUPABASE_POOLER_URL`` as
    the ``postgres.<ref>`` role, which OWNS every ``public.*`` table.
    Postgres does not apply RLS to table owners (and ``FORCE ROW LEVEL
    SECURITY`` only forces it for non-superusers). Concretely: every
    SQL statement in this router bypasses RLS. The RLS policies on
    events / errors / admin_audit_log etc. exist for the PostgREST
    surface (browser-side ``createServerClient`` reads), NOT FastAPI.
  - **Therefore ``Depends(require_admin)`` is the ONLY gate on every
    route in this module.** If you add a new route here, you MUST
    declare ``_admin: AdminUser = Depends(require_admin)`` (or include
    it in router-level ``dependencies=[...]``). There is no second
    layer — RLS will not save you.
  - Service_role is also not used here; ``require_admin`` itself reads
    ``user_profiles.role`` through the same connection (which owns the
    table, so the lookup succeeds without service_role).
  - All filters use positional asyncpg params ``$1, $2, …`` so SQL
    injection via query strings is structurally impossible
    (T-32-09-02).

Schema notes:
  - public.events has ``occurred_at`` (not ``created_at``) — see migration
    20260424001000.
  - search_tsv columns exist on events / errors / admin_audit_log; users
    list uses plain ``ILIKE`` over email + display_name because user_profiles
    has no FTS column today.
"""
from __future__ import annotations

import json
import logging
import os
import time
from datetime import datetime

import asyncpg

logger = logging.getLogger(__name__)

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from api.auth import AdminUser, require_admin
from api.cursor import decode_cursor, encode_cursor
from api.db import get_pool
from api.services.admin_audit import record_admin_get
from api.services.sql_helpers import WhereBuilder
from api.schemas.admin import (
    AuditOut,
    ErrorOut,
    EventOut,
    KPIResponse,
    Paginated,
    UserOut,
)

router = APIRouter(prefix='/api/admin', tags=['admin'])


# ---------------------------------------------------------------------------
# GET /api/admin/kpis
# ---------------------------------------------------------------------------


@router.get('/kpis', response_model=KPIResponse)
async def get_kpis(
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
) -> KPIResponse:
    """Return the 8 dashboard KPIs in a single round trip.

    SQL packs every counter into one statement so we make exactly one
    asyncpg call per /api/admin/kpis hit.
    """
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            '''
            WITH
              today_events AS (
                SELECT count(*)::int AS n FROM events
                WHERE occurred_at >= current_date
              ),
              err24 AS (
                SELECT count(*)::int AS n FROM errors
                WHERE occurred_at > now() - interval '24 hours'
              ),
              active24 AS (
                SELECT count(DISTINCT user_id)::int AS n FROM events
                WHERE occurred_at > now() - interval '24 hours'
                  AND user_id IS NOT NULL
              ),
              signups_today AS (
                SELECT count(*)::int AS n FROM events
                WHERE occurred_at >= current_date AND event_type = 'signup'
              ),
              runs_today AS (
                SELECT count(*)::int AS n FROM events
                WHERE occurred_at >= current_date AND event_type = 'run_completed'
              ),
              lessons_today AS (
                SELECT count(*)::int AS n FROM events
                WHERE occurred_at >= current_date AND event_type = 'lesson_completed'
              ),
              rev_today AS (
                SELECT COALESCE(sum(amount_cents), 0)::int AS n
                FROM payments
                WHERE created_at >= current_date AND status = 'paid'
              )
            SELECT
              (SELECT n FROM today_events)   AS today_events,
              (SELECT n FROM err24)          AS errors_24h,
              (SELECT n FROM active24)       AS active_users_24h,
              (SELECT n FROM signups_today)  AS signups_today,
              (SELECT n FROM rev_today)      AS revenue_today_cents,
              (SELECT n FROM runs_today)     AS runs_today,
              (SELECT n FROM lessons_today)  AS lessons_today
            ''',
        )
    return KPIResponse(**dict(row))


# ---------------------------------------------------------------------------
# GET /api/admin/events
# ---------------------------------------------------------------------------


@router.get('/events', response_model=Paginated[EventOut])
async def list_events(
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    event_type: str | None = None,
    surface: str | None = None,
    from_: str | None = Query(None, alias='from'),
    to: str | None = None,
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
) -> Paginated[EventOut]:
    """Cursor-paginated event log feed.

    Filters: search (FTS on search_tsv), event_type, surface, from/to time
    bounds. Cursor sort is (occurred_at DESC, id DESC) for stable keyset
    pagination.
    """
    wb = WhereBuilder()
    if search:
        wb.add("search_tsv @@ plainto_tsquery('english', {})", search)
    if event_type:
        wb.add('event_type = {}', event_type)
    if surface:
        wb.add('surface = {}', surface)
    if from_:
        wb.add('occurred_at >= {}', _parse_iso(from_))
    if to:
        wb.add('occurred_at <= {}', _parse_iso(to))
    if cursor:
        c = decode_cursor(cursor)
        wb.add('(occurred_at, id) < ({}, {}::uuid)', _parse_iso(c['occurred_at']), c['id'])

    where, args = wb.build()
    sql = f'''
        SELECT id, occurred_at, surface, event_type, user_id, session_id, properties
        FROM events
        {where}
        ORDER BY occurred_at DESC, id DESC
        LIMIT {limit + 1}
    '''
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    has_more = len(rows) > limit
    rows = list(rows[:limit])
    next_cursor = None
    if has_more and rows:
        last = rows[-1]
        next_cursor = encode_cursor(
            {'occurred_at': last['occurred_at'].isoformat(), 'id': str(last['id'])}
        )
    return Paginated[EventOut](
        items=[EventOut(**_event_row(r)) for r in rows],
        next_cursor=next_cursor,
        has_more=has_more,
    )


# ---------------------------------------------------------------------------
# GET /api/admin/errors
# ---------------------------------------------------------------------------


@router.get('/errors', response_model=Paginated[ErrorOut])
async def list_errors(
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    level: str | None = None,
    surface: str | None = None,
    from_: str | None = Query(None, alias='from'),
    to: str | None = None,
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
) -> Paginated[ErrorOut]:
    """Cursor-paginated error log feed.

    Filters: search (FTS on search_tsv), level, surface, from/to. Same
    keyset pagination shape as /events.
    """
    wb = WhereBuilder()
    if search:
        wb.add("search_tsv @@ plainto_tsquery('english', {})", search)
    if level:
        wb.add('level = {}', level)
    if surface:
        wb.add('surface = {}', surface)
    if from_:
        wb.add('occurred_at >= {}', _parse_iso(from_))
    if to:
        wb.add('occurred_at <= {}', _parse_iso(to))
    if cursor:
        c = decode_cursor(cursor)
        wb.add('(occurred_at, id) < ({}, {}::uuid)', _parse_iso(c['occurred_at']), c['id'])

    where, args = wb.build()
    sql = f'''
        SELECT id, occurred_at, level, surface, route, message, user_id
        FROM errors
        {where}
        ORDER BY occurred_at DESC, id DESC
        LIMIT {limit + 1}
    '''
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    has_more = len(rows) > limit
    rows = list(rows[:limit])
    next_cursor = None
    if has_more and rows:
        last = rows[-1]
        next_cursor = encode_cursor(
            {'occurred_at': last['occurred_at'].isoformat(), 'id': str(last['id'])}
        )
    return Paginated[ErrorOut](
        items=[ErrorOut(**dict(r)) for r in rows],
        next_cursor=next_cursor,
        has_more=has_more,
    )


# ---------------------------------------------------------------------------
# GET /api/admin/audit
# ---------------------------------------------------------------------------


@router.get('/audit', response_model=Paginated[AuditOut])
async def list_audit(
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    actor_user_id: str | None = None,
    route: str | None = None,
    from_: str | None = Query(None, alias='from'),
    to: str | None = None,
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
) -> Paginated[AuditOut]:
    """Cursor-paginated admin_audit_log feed."""
    wb = WhereBuilder()
    if search:
        wb.add("search_tsv @@ plainto_tsquery('english', {})", search)
    if actor_user_id:
        wb.add('actor_user_id = {}::uuid', actor_user_id)
    if route:
        wb.add('route = {}', route)
    if from_:
        wb.add('occurred_at >= {}', _parse_iso(from_))
    if to:
        wb.add('occurred_at <= {}', _parse_iso(to))
    if cursor:
        c = decode_cursor(cursor)
        wb.add('(occurred_at, id) < ({}, {}::uuid)', _parse_iso(c['occurred_at']), c['id'])

    where, args = wb.build()
    sql = f'''
        SELECT id, occurred_at, actor_user_id, route, verb, target_id,
               response_status, duration_ms
        FROM admin_audit_log
        {where}
        ORDER BY occurred_at DESC, id DESC
        LIMIT {limit + 1}
    '''
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    has_more = len(rows) > limit
    rows = list(rows[:limit])
    next_cursor = None
    if has_more and rows:
        last = rows[-1]
        next_cursor = encode_cursor(
            {'occurred_at': last['occurred_at'].isoformat(), 'id': str(last['id'])}
        )
    return Paginated[AuditOut](
        items=[AuditOut(**dict(r)) for r in rows],
        next_cursor=next_cursor,
        has_more=has_more,
    )


# ---------------------------------------------------------------------------
# GET /api/admin/users
# ---------------------------------------------------------------------------


@router.get('/users', response_model=Paginated[UserOut])
async def list_users(
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    role: str | None = None,
    signup_from: datetime | None = None,
    signup_to: datetime | None = None,
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
) -> Paginated[UserOut]:
    """Cursor-paginated user list, read straight from public.user_metrics.

    Wave 10 (ECC database/M-9): replaced the auth.users + user_profiles
    JOIN with a single SELECT against the precomputed user_metrics table.
    The table is kept fresh by the triggers in
    20260503230000_user_metrics_precompute.sql plus an hourly pg_cron
    safety-net refresh. Ordering on user_id DESC stays stable for cursor
    pagination — last_active_at / total_spend_cents have their own indexes
    for future sort options but the default surface ordering is unchanged.
    """
    wb = WhereBuilder()
    if search:
        # Two placeholders because asyncpg does not collapse duplicate
        # values; the extra parameter slot is cheap.
        pattern = f'%{search}%'
        wb.add('(um.email ILIKE {} OR um.display_name ILIKE {})', pattern, pattern)
    if role:
        wb.add('um.role = {}', role)
    if signup_from is not None:
        wb.add('um.signup_at >= {}', signup_from)
    if signup_to is not None:
        wb.add('um.signup_at < {}', signup_to)
    if cursor:
        c = decode_cursor(cursor)
        wb.add('um.user_id < {}::uuid', c['user_id'])

    where, args = wb.build()
    sql = f'''
        SELECT
          um.user_id,
          um.email,
          um.display_name,
          um.role,
          um.signup_at AS created_at,
          um.last_active_at,
          um.tools_used,
          um.total_spend_cents
        FROM public.user_metrics um
        {where}
        ORDER BY um.user_id DESC
        LIMIT {limit + 1}
    '''
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    has_more = len(rows) > limit
    rows = list(rows[:limit])
    next_cursor = None
    if has_more and rows:
        next_cursor = encode_cursor({'user_id': str(rows[-1]['user_id'])})
    return Paginated[UserOut](
        items=[UserOut(**dict(r)) for r in rows],
        next_cursor=next_cursor,
        has_more=has_more,
    )


# ---------------------------------------------------------------------------
# GET /api/admin/tools (Plan 33-16)
# ---------------------------------------------------------------------------


# Surface mapping for /tools. Each tool aggregates events from one or more
# `surface` values written by the four producers (web-next client,
# training, comparison tool / FastAPI emits).
_TOOL_SURFACE_MAP: dict[str, list[str]] = {
    'compare': ['comparison-tool', 'fastapi'],
    'training': ['training', 'fastapi'],
    'website': ['web-next'],
}


class ToolEventRow(BaseModel):
    """Single recent-activity row for a per-tool sub-page."""

    model_config = ConfigDict(extra='forbid')
    id: str
    occurred_at: datetime
    event_type: str
    user_id: str | None = None
    user_email: str | None = None
    properties: dict = Field(default_factory=dict)


class ToolMetricsResponse(BaseModel):
    """Per-tool KPI bundle + recent activity. Plan 33-16 SC #3."""

    model_config = ConfigDict(extra='forbid')
    tool: str
    kpis: dict[str, int] = Field(default_factory=dict)
    recent: list[ToolEventRow] = Field(default_factory=list)
    next_cursor: str | None = None


@router.get('/tools', response_model=ToolMetricsResponse)
async def tool_metrics(
    tool: str = Query(..., pattern=r'^(compare|training|website)$'),
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
) -> ToolMetricsResponse:
    """Return per-tool KPI counts (last 24h, by event_type) + recent activity.

    KPIs: count of each event_type in the last 24h on this tool's surfaces.
    Recent: the latest ``limit`` events on this tool's surfaces, with cursor
    pagination on (occurred_at DESC, id DESC).

    Surface filter is parameterized via ``surface = ANY($1)`` so the query
    is structurally injection-proof; the tool name itself is constrained at
    the route boundary by the regex in Query() (T-32-16-01).
    """
    surfaces = _TOOL_SURFACE_MAP[tool]

    # KPIs — per event_type counts in last 24h.
    kpi_sql = '''
        SELECT event_type, count(*)::int AS c
        FROM public.events
        WHERE surface = ANY($1)
          AND occurred_at > now() - interval '24 hours'
        GROUP BY 1
        ORDER BY 2 DESC
        LIMIT 20
    '''

    # Recent events — keyset cursor on (occurred_at, id). Use WhereBuilder
    # so the cursor placeholder math stays declarative (api/01 M-1).
    # Column refs are qualified with `e.` because the SELECT joins auth.users
    # below; an unqualified `id` or `occurred_at` would be ambiguous.
    wb = WhereBuilder()
    wb.add('e.surface = ANY({})', surfaces)
    if cursor:
        c = decode_cursor(cursor)
        wb.add(
            '(e.occurred_at, e.id) < ({}, {}::uuid)',
            _parse_iso(c['occurred_at']), c['id'],
        )
    where, recent_args = wb.build()
    # Join auth.users so the admin recent-activity table can label rows by
    # operator email instead of the first 8 chars of a UUID. LEFT JOIN keeps
    # anonymous events (user_id IS NULL) in the result set.
    recent_sql = f'''
        SELECT e.id, e.occurred_at, e.event_type, e.user_id,
               u.email AS user_email, e.properties
        FROM public.events e
        LEFT JOIN auth.users u ON u.id = e.user_id
        {where}
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT {limit + 1}
    '''

    async with pool.acquire() as conn:
        kpi_rows = await conn.fetch(kpi_sql, surfaces)
        recent_rows = await conn.fetch(recent_sql, *recent_args)

    items_raw = list(recent_rows[:limit])
    next_cursor = None
    if len(recent_rows) > limit and items_raw:
        last = items_raw[-1]
        next_cursor = encode_cursor(
            {'occurred_at': last['occurred_at'].isoformat(), 'id': str(last['id'])}
        )

    kpis = {r['event_type']: r['c'] for r in kpi_rows}
    recent = [ToolEventRow(**_event_row_str(r)) for r in items_raw]
    return ToolMetricsResponse(
        tool=tool,
        kpis=kpis,
        recent=recent,
        next_cursor=next_cursor,
    )


# ---------------------------------------------------------------------------
# GET /api/admin/users/{user_id}/timeline (Plan 33-16)
# ---------------------------------------------------------------------------


class UserProfileOut(BaseModel):
    """Enriched user profile shown on /admin/users/[id]."""

    model_config = ConfigDict(extra='forbid')
    id: str
    email: str
    display_name: str | None = None
    role: str | None = None
    signup_at: datetime
    last_active_at: datetime | None = None
    tools_used: list[str] = Field(default_factory=list)
    total_spend_cents: int = 0


class UserRunRow(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str
    status: str
    cost_cents: int
    finished_at: datetime | None = None


class UserPaymentRow(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str
    amount_cents: int
    status: str
    created_at: datetime


class UserTimelineResponse(BaseModel):
    """Full 360 payload for /admin/users/[id]. Plan 33-16 SC #5."""

    model_config = ConfigDict(extra='forbid')
    profile: UserProfileOut
    runs: list[UserRunRow] = Field(default_factory=list)
    lessons: list[ToolEventRow] = Field(default_factory=list)
    payments: list[UserPaymentRow] = Field(default_factory=list)
    events: list[ToolEventRow] = Field(default_factory=list)


@router.get('/users/{user_id}/timeline', response_model=UserTimelineResponse)
async def user_timeline(
    user_id: str,
    pool=Depends(get_pool),
    admin: AdminUser = Depends(require_admin),
) -> UserTimelineResponse:
    """Return the user 360 view: profile + runs + payments + last 50 events.

    Profile JOINs user_profiles to auth.users and computes ``last_active_at``
    as max(events.occurred_at). ``tools_used`` is the distinct set of
    surfaces the user has emitted events from. ``total_spend_cents`` sums
    succeeded payments.

    404 if no auth.users row matches user_id (T-32-16-02).

    writes an audit row recording which user_id was
    inspected so revoked-admin scenarios can answer "what data did this
    user pull before access was cut?".
    """
    await record_admin_get(
        pool,
        actor_user_id=admin.id,
        route='/api/admin/users/{user_id}/timeline',
        target_id=user_id,
    )
    async with pool.acquire() as conn:
        # Wave 10 (ECC database/M-9): the four-way JOIN that built the
        # user-360 header now reads directly from public.user_metrics. The
        # event triggers in 20260503230000_user_metrics_precompute.sql
        # keep the row real-time; the hourly pg_cron is the safety net.
        # total_spend_cents widens to bigint in the table — cast back to
        # int for the schema since per-user lifetime spend stays well
        # under 2^31 cents.
        profile_row = await conn.fetchrow(
            '''
            SELECT
              um.user_id AS id,
              um.email,
              um.display_name,
              um.role,
              um.signup_at,
              um.last_active_at,
              um.tools_used,
              um.total_spend_cents::int AS total_spend_cents
            FROM public.user_metrics um
            WHERE um.user_id = $1::uuid
            ''',
            user_id,
        )
        if not profile_row:
            raise HTTPException(404, {'error': 'user_not_found'})

        runs_rows = await conn.fetch(
            '''
            SELECT
              id::text AS id,
              status,
              COALESCE((
                SELECT sum(amount_cents)::int
                FROM public.payments sp
                WHERE sp.run_id = comparison_runs.id
                  AND sp.status = 'paid'
              ), 0) AS cost_cents,
              completed_at AS finished_at
            FROM public.comparison_runs
            WHERE user_id = $1::uuid
            ORDER BY completed_at DESC NULLS LAST, created_at DESC
            LIMIT 50
            ''',
            user_id,
        )

        payments_rows = await conn.fetch(
            '''
            SELECT id::text AS id, amount_cents, status, created_at
            FROM public.payments
            WHERE user_id = $1::uuid
            ORDER BY created_at DESC
            LIMIT 50
            ''',
            user_id,
        )

        # NULL AS user_email keeps the projection aligned with ToolEventRow.
        # The per-user timeline already renders the user's email in the
        # page header, so no join is needed here.
        events_rows = await conn.fetch(
            '''
            SELECT id, event_type, occurred_at, user_id,
                   NULL::text AS user_email, properties
            FROM public.events
            WHERE user_id = $1::uuid
            ORDER BY occurred_at DESC
            LIMIT 50
            ''',
            user_id,
        )

    events = [ToolEventRow(**_event_row_str(r)) for r in events_rows]
    lessons = [e for e in events if e.event_type == 'lesson_completed']

    profile_dict = dict(profile_row)
    profile = UserProfileOut(
        id=str(profile_dict['id']),
        email=profile_dict['email'] or '',
        display_name=profile_dict['display_name'],
        role=profile_dict['role'],
        signup_at=profile_dict['signup_at'],
        last_active_at=profile_dict['last_active_at'],
        tools_used=list(profile_dict['tools_used'] or []),
        total_spend_cents=profile_dict['total_spend_cents'] or 0,
    )

    runs = [
        UserRunRow(
            id=r['id'],
            status=r['status'],
            cost_cents=r['cost_cents'] or 0,
            finished_at=r['finished_at'],
        )
        for r in runs_rows
    ]
    payments = [
        UserPaymentRow(
            id=r['id'],
            amount_cents=r['amount_cents'],
            status=r['status'],
            created_at=r['created_at'],
        )
        for r in payments_rows
    ]

    return UserTimelineResponse(
        profile=profile,
        runs=runs,
        lessons=lessons,
        payments=payments,
        events=events,
    )


# ---------------------------------------------------------------------------
# Plan 33-17 — reports / revenue / system / alerts
#
# Each endpoint depends on `require_admin`. Schemas reflect the live DB:
#   - comparison_runs has created_at/started_at/completed_at, tier,
#     competitors_read, competitors_total,
#     home_dispensary_id (NOT home_store_id). No per-stage timing
#     columns; queue/read/score/render breakdown is computed from
#     created_at/started_at/completed_at deltas.
#   - payments has status (not event_type), refund_reason,
#     external_charge_id, run_id (nullable for academy SKUs).
#   - alert_conditions_state has last_payload (NOT last_context).
# ---------------------------------------------------------------------------


# ---- Reports -------------------------------------------------------------


@router.get('/reports')
async def list_reports(
    cursor: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    status: str | None = None,
    search: str | None = None,
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
):
    """Cursor-paginated comparison_runs feed for /admin/reports list."""
    wb = WhereBuilder()
    if status:
        wb.add('r.status = {}', status)
    if search:
        # comparison_runs has no search_tsv column; fall back to id prefix
        # and tier/status equality match for now.
        pattern = f'%{search}%'
        wb.add(
            '(r.status ILIKE {} OR r.tier ILIKE {} OR r.id::text ILIKE {})',
            pattern, pattern, pattern,
        )
    if cursor:
        c = decode_cursor(cursor)
        wb.add('(r.created_at, r.id) < ({}, {}::uuid)', _parse_iso(c['created_at']), c['id'])

    where, args = wb.build()
    # LEFT JOIN auth.users so the row carries the operator's email; the
    # admin reports list renders email instead of just user_id slice. JOIN
    # is LEFT to preserve runs from users that have since been deleted.
    sql = f'''
        SELECT
          r.id,
          r.user_id,
          u.email AS user_email,
          r.home_dispensary_id,
          r.status,
          r.tier,
          r.created_at,
          r.started_at,
          r.completed_at,
          r.competitors_read,
          r.competitors_total,
          sp.amount_cents AS cost_cents
        FROM public.comparison_runs r
        LEFT JOIN auth.users u ON u.id = r.user_id
        LEFT JOIN LATERAL (
          SELECT amount_cents FROM public.payments
          WHERE run_id = r.id
          ORDER BY created_at DESC LIMIT 1
        ) sp ON true
        {where}
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT {limit + 1}
    '''
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    has_more = len(rows) > limit
    rows = list(rows[:limit])
    next_cursor = None
    if has_more and rows:
        last = rows[-1]
        next_cursor = encode_cursor(
            {
                'created_at': last['created_at'].isoformat(),
                'id': str(last['id']),
            }
        )
    items = [
        {
            'id': str(r['id']),
            'user_id': str(r['user_id']) if r['user_id'] else None,
            'user_email': r['user_email'],
            'home_dispensary_id': str(r['home_dispensary_id'])
            if r['home_dispensary_id']
            else None,
            'status': r['status'],
            'tier': r['tier'],
            'created_at': r['created_at'].isoformat() if r['created_at'] else None,
            'started_at': r['started_at'].isoformat() if r['started_at'] else None,
            'completed_at': r['completed_at'].isoformat()
            if r['completed_at']
            else None,
            'competitors_read': r['competitors_read'] or 0,
            'competitors_total': r['competitors_total'] or 0,
            'cost_cents': r['cost_cents'] or 0,
        }
        for r in rows
    ]
    return {'items': items, 'next_cursor': next_cursor, 'has_more': has_more}


@router.get('/reports/{run_id}')
async def get_report(
    run_id: str,
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
):
    """Per-run detail with timing breakdown.

    Phase 35 (33-17 cleanup): comparison_runs now stores real per-stage
    durations (read_ms / score_ms / render_ms) written by the pipeline
    executor. Older runs predate the migration and have NULLs in those
    columns; this endpoint surfaces them as-is and lets the page fall
    back to the timestamp-derived totals.

    queue_wait_ms / work_ms / total_ms continue to be derived from
    created_at / started_at / completed_at. They're cheap and they cover
    the queue-wait gap that the per-stage columns can't (the work was
    already started at started_at, not when the row was created).
    """
    async with pool.acquire() as conn:
        run = await conn.fetchrow(
            '''
            SELECT
              r.id, r.user_id, r.home_dispensary_id, r.status, r.tier,
              r.created_at, r.started_at, r.completed_at,
              r.competitors_read, r.competitors_total,
              r.read_ms, r.score_ms, r.render_ms,
              EXTRACT(EPOCH FROM (r.started_at - r.created_at)) * 1000
                AS queue_wait_ms,
              EXTRACT(EPOCH FROM (r.completed_at - r.started_at)) * 1000
                AS work_ms,
              EXTRACT(EPOCH FROM (r.completed_at - r.created_at)) * 1000
                AS total_ms,
              sp.amount_cents AS cost_cents,
              sp.status AS payment_status
            FROM public.comparison_runs r
            LEFT JOIN LATERAL (
              SELECT amount_cents, status FROM public.payments
              WHERE run_id = r.id
              ORDER BY created_at DESC LIMIT 1
            ) sp ON true
            WHERE r.id = $1::uuid
            ''',
            run_id,
        )
    if not run:
        raise HTTPException(404, {'error': 'run_not_found', 'code': 'not_found'})

    return {
        'id': str(run['id']),
        'user_id': str(run['user_id']) if run['user_id'] else None,
        'home_dispensary_id': str(run['home_dispensary_id'])
        if run['home_dispensary_id']
        else None,
        'status': run['status'],
        'tier': run['tier'],
        'created_at': run['created_at'].isoformat() if run['created_at'] else None,
        'started_at': run['started_at'].isoformat() if run['started_at'] else None,
        'completed_at': run['completed_at'].isoformat()
        if run['completed_at']
        else None,
        'competitors_read': run['competitors_read'] or 0,
        'competitors_total': run['competitors_total'] or 0,
        'queue_wait_ms': float(run['queue_wait_ms'])
        if run['queue_wait_ms'] is not None
        else None,
        'work_ms': float(run['work_ms']) if run['work_ms'] is not None else None,
        'total_ms': float(run['total_ms']) if run['total_ms'] is not None else None,
        # Phase 35 (33-17): NULL on runs that predate the migration; the
        # page renders "—" for those and keeps showing queue/work/total.
        'read_ms': run['read_ms'],
        'score_ms': run['score_ms'],
        'render_ms': run['render_ms'],
        'cost_cents': run['cost_cents'] or 0,
        'payment_status': run['payment_status'],
    }


# ---- Revenue ------------------------------------------------------------


@router.get('/revenue')
async def revenue_overview(
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
):
    """Daily revenue rollup + drift state + recent transactions.

    No live payment-processor API call: the nightly reconcile cron (Plan 33-12)
    already maintains alert_conditions_state['stripe_drift']. Page reads
    only from the local payments + alert_conditions_state tables.
    """
    async with pool.acquire() as conn:
        daily = await conn.fetch(
            '''
            SELECT
              date_trunc('day', created_at) AS day,
              sum(amount_cents)::bigint AS cents,
              count(*)::int AS n
            FROM public.payments
            WHERE created_at > now() - interval '60 days'
              AND status = 'paid'
            GROUP BY 1
            ORDER BY 1 DESC
            '''
        )
        drift = await conn.fetchrow(
            '''
            SELECT condition_key, currently_firing, last_fired_at,
                   last_checked_at, last_payload
            FROM public.alert_conditions_state
            WHERE condition_key = 'stripe_drift'
            '''
        )
        recent = await conn.fetch(
            '''
            SELECT id, user_id, run_id, course_id, processor,
                   external_charge_id, external_session_id, external_payment_id,
                   refund_reason, amount_cents, status, currency,
                   card_last4, created_at, updated_at
            FROM payments
            ORDER BY created_at DESC
            LIMIT 100
            '''
        )

    def _drift(d) -> dict | None:
        if not d:
            return None
        payload = d['last_payload']
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except json.JSONDecodeError:
                payload = None
        return {
            'condition_key': d['condition_key'],
            'currently_firing': bool(d['currently_firing']),
            'last_fired_at': d['last_fired_at'].isoformat()
            if d['last_fired_at']
            else None,
            'last_checked_at': d['last_checked_at'].isoformat()
            if d['last_checked_at']
            else None,
            'last_payload': payload,
        }

    return {
        'daily': [
            {
                'day': r['day'].isoformat() if r['day'] else None,
                'cents': int(r['cents'] or 0),
                'count': r['n'],
            }
            for r in daily
        ],
        'drift_state': _drift(drift),
        'recent': [
            {
                'id': str(r['id']),
                'user_id': str(r['user_id']) if r['user_id'] else None,
                'run_id': str(r['run_id']) if r['run_id'] else None,
                'course_id': str(r['course_id']) if r['course_id'] else None,
                'processor': r['processor'],
                'status': r['status'],
                'amount_cents': r['amount_cents'] or 0,
                'currency': r['currency'],
                'external_charge_id': r['external_charge_id'],
                'external_session_id': r['external_session_id'],
                'external_payment_id': r['external_payment_id'],
                'card_last4': r['card_last4'],
                'refund_reason': r['refund_reason'],
                'created_at': r['created_at'].isoformat()
                if r['created_at']
                else None,
                'updated_at': r['updated_at'].isoformat()
                if r['updated_at']
                else None,
            }
            for r in recent
        ],
    }


class RefundRequest(BaseModel):
    """Phase 36: refund by payments.id, not stripe charge_id.

    The /admin/revenue table now lists payments rows directly so the
    admin UI passes a payment_id from the row.
    """
    payment_id: str = Field(..., min_length=1)
    reason: str = Field(..., min_length=1, max_length=500)


@router.post('/revenue/refund')
async def refund_payment(
    body: RefundRequest,
    pool=Depends(get_pool),
    admin: AdminUser = Depends(require_admin),
):
    """Issue a refund via the configured payment processor.

    Phase 36: delegates to api.services.payments.factory.get_processor().
    The processor returns a structured RefundResult; admin UI surfaces
    error_code / error_message when success=False so admins see WHY a
    refund failed (e.g. wrong last-4 mismatch).

    The webhook eventually fires payment.refunded -> handle_payment_refunded
    flips payments.status='refunded'. We do NOT pre-flip here.
    """
    from api.services.payments.factory import get_processor

    async with pool.acquire() as conn:
        payment = await conn.fetchrow(
            '''
            SELECT id, processor, external_payment_id, amount_cents, card_last4
            FROM public.payments WHERE id = $1::uuid
            ''',
            body.payment_id,
        )
    if payment is None:
        raise HTTPException(404, {'error': 'payment_not_found'})
    if not payment['external_payment_id']:
        raise HTTPException(409, {'error': 'payment_not_captured'})
    if not payment['card_last4']:
        raise HTTPException(409, {'error': 'last4_missing'})

    proc = get_processor()
    if proc.name != payment['processor']:
        raise HTTPException(
            409,
            {'error': f'processor_mismatch: row={payment["processor"]}, configured={proc.name}'},
        )

    result = await proc.refund(
        external_payment_id=payment['external_payment_id'],
        amount_cents=payment['amount_cents'],
        card_last4=payment['card_last4'],
        reason=body.reason,
    )

    response_payload = {
        'success': result.success,
        'external_refund_id': result.external_refund_id,
        'error_code': result.error_code,
        'error_message': result.error_message,
    }
    request_payload = body.model_dump()

    async with pool.acquire() as conn:
        await conn.execute(
            '''
            INSERT INTO public.admin_audit_log
              (actor_user_id, route, verb, request_body, target_id,
               before_snapshot, after_snapshot, response_status, duration_ms)
            VALUES ($1::uuid, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8, $9)
            ''',
            admin.id,
            '/api/admin/revenue/refund',
            'POST',
            json.dumps(request_payload),
            body.payment_id,
            None,
            json.dumps(response_payload),
            200,
            0,
        )

    return response_payload


# ---- System -------------------------------------------------------------


@router.get('/system')
async def system_overview(
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
):
    """API latency + error rollups + DB size for /admin/system.

    Wave 14: each section degrades independently. A fresh DB without
    the metrics_hourly table (api/01 H-5) used to 500 the whole route
    on the first SELECT; now ``latency`` simply renders as ``[]`` and
    the rest of the response still serves (test-coverage M-7 c).
    """
    async with pool.acquire() as conn:
        try:
            latency = await conn.fetch(
                '''
                SELECT metric, hour_bucket, value
                FROM public.metrics_hourly
                WHERE hour_bucket > now() - interval '24 hours'
                ORDER BY hour_bucket DESC, metric
                '''
            )
        except asyncpg.exceptions.UndefinedTableError:
            latency = []
        recent_errors = await conn.fetch(
            '''
            SELECT id, occurred_at, level, surface, route, message,
                   build_sha, request_id
            FROM public.errors
            ORDER BY occurred_at DESC
            LIMIT 100
            '''
        )
        db_size = await conn.fetchval('SELECT pg_database_size(current_database())')
    return {
        'latency': [
            {
                'metric': r['metric'],
                'hour_bucket': r['hour_bucket'].isoformat()
                if r['hour_bucket']
                else None,
                'value': float(r['value']) if r['value'] is not None else None,
            }
            for r in latency
        ],
        'recent_errors': [
            {
                'id': str(r['id']),
                'occurred_at': r['occurred_at'].isoformat()
                if r['occurred_at']
                else None,
                'level': r['level'],
                'surface': r['surface'],
                'route': r['route'],
                'message': r['message'],
                'build_sha': r['build_sha'],
                'request_id': r['request_id'],
            }
            for r in recent_errors
        ],
        'db_size_bytes': int(db_size) if db_size is not None else 0,
    }


# ---- Alerts -------------------------------------------------------------


@router.get('/alerts')
async def list_alerts(
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
):
    """Return every alert_conditions_state row for /admin/alerts list."""
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            '''
            SELECT condition_key, currently_firing, last_fired_at,
                   last_checked_at, last_payload
            FROM public.alert_conditions_state
            ORDER BY condition_key
            '''
        )

    def _payload(p):
        if isinstance(p, str):
            try:
                return json.loads(p)
            except json.JSONDecodeError:
                return None
        return p

    return {
        'items': [
            {
                'condition_key': r['condition_key'],
                'currently_firing': bool(r['currently_firing']),
                'last_fired_at': r['last_fired_at'].isoformat()
                if r['last_fired_at']
                else None,
                'last_checked_at': r['last_checked_at'].isoformat()
                if r['last_checked_at']
                else None,
                'last_payload': _payload(r['last_payload']),
            }
            for r in rows
        ]
    }


@router.get('/alerts/{key}/history')
async def alert_history(
    key: str,
    limit: int = Query(50, ge=1, le=200),
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
):
    """Recent firings for a single alert condition.

    Pulls audit rows whose route is a cron entrypoint matching the
    condition. Edge Functions write rows like
    route='cron:stripe_reconcile', after_snapshot containing the
    condition_key. We match on either after_snapshot->>'condition_key'
    or request_body->>'condition' to be tolerant of writer variants.
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            '''
            SELECT id, occurred_at, route, request_body, after_snapshot,
                   response_status
            FROM public.admin_audit_log
            WHERE (route LIKE 'cron:%' OR route LIKE 'edge:%')
              AND (
                (after_snapshot->>'condition_key') = $1
                OR (request_body->>'condition') = $1
                OR (request_body->>'condition_key') = $1
              )
            ORDER BY occurred_at DESC
            LIMIT $2
            ''',
            key,
            limit,
        )

    def _j(v):
        if isinstance(v, str):
            try:
                return json.loads(v)
            except json.JSONDecodeError:
                return None
        return v

    return {
        'items': [
            {
                'id': str(r['id']),
                'occurred_at': r['occurred_at'].isoformat()
                if r['occurred_at']
                else None,
                'route': r['route'],
                'request_body': _j(r['request_body']),
                'after_snapshot': _j(r['after_snapshot']),
                'response_status': r['response_status'],
            }
            for r in rows
        ]
    }


# ---- Platform health -----------------------------------------------------


@router.get('/platform')
async def platform_health(
    pool=Depends(get_pool),
    _admin: AdminUser = Depends(require_admin),
):
    """Roll up external-service health for /admin/platform (Phase 35 #42).

    No new infra; every signal is derived from existing tables + a single
    DB round-trip. Two seconds is the worst-case budget per request.

    Cards:
      - DB: SELECT 1 latency in ms (we're already inside the same pool, so
        this is the trip from FastAPI worker → Supabase pooler).
      - Payment webhook: latest payment_webhook_events.received_at.
      - Procrastinate: status counts on procrastinate_jobs (background task
        queue). 'doing' jobs older than 5 min are counted as 'stuck'.

    The Web (Cloudflare) and API (Railway) cards are computed client-side —
    if /admin/platform rendered, both are obviously up. We surface DB
    latency separately because pool exhaustion / Supabase incident is the
    most common silent failure mode.
    """
    async with pool.acquire() as conn:
        # 1. DB ping — separate from the "everything else" query so we get a
        #    pure round-trip number rather than including aggregate work.
        t0 = time.perf_counter()
        await conn.fetchval('SELECT 1')
        db_ping_ms = int((time.perf_counter() - t0) * 1000)

        # 2. Payment webhook freshness — null if the table is empty
        #    (which is normal for a quiet day; the page renders 'no events
        #    in last 24h' as yellow rather than red).
        webhook_row = await conn.fetchrow(
            '''
            SELECT max(received_at) AS latest, count(*)::int AS count_24h
            FROM public.payment_webhook_events
            WHERE received_at > now() - interval '24 hours'
            '''
        )

        # 3. Procrastinate queue — count by status. 'doing' rows older than
        #    5 minutes are likely stuck (worker died mid-task); we surface
        #    them as a separate counter so the page can red-flag them.
        #
        # Wave 14: a fresh DB without procrastinate migrations applied
        # raises UndefinedTableError on this query. Wrap and degrade —
        # the platform page is the operator's "is everything up?" view,
        # so 500ing the whole route over a missing optional table is
        # exactly the wrong failure mode (test-coverage M-7 a).
        procrastinate_status: str = 'ok'
        try:
            proc_rows = await conn.fetch(
                '''
                SELECT status, count(*)::int AS n
                FROM public.procrastinate_jobs
                GROUP BY status
                '''
            )
            stuck_doing = await conn.fetchval(
                '''
                SELECT count(*)::int FROM public.procrastinate_jobs
                WHERE status = 'doing'
                  AND scheduled_at < now() - interval '5 minutes'
                '''
            )
        except asyncpg.exceptions.UndefinedTableError:
            procrastinate_status = 'table_missing'
            proc_rows = []
            stuck_doing = 0

    return {
        'db': {
            'ping_ms': db_ping_ms,
        },
        'payment_webhook': {
            'latest': webhook_row['latest'].isoformat() if webhook_row and webhook_row['latest'] else None,
            'count_24h': int(webhook_row['count_24h']) if webhook_row else 0,
        },
        'task_queue': {
            'by_status': {r['status']: int(r['n']) for r in proc_rows},
            'stuck_doing': int(stuck_doing or 0),
        },
        'procrastinate_status': procrastinate_status,
    }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _parse_iso(value: str | datetime) -> datetime:
    """Parse an ISO-8601 string to datetime, pass through if already typed.

    Trailing ``Z`` is normalized to ``+00:00`` (Python <3.11 compatibility
    quirk that ``fromisoformat`` only handles cleanly on 3.11+; this is a
    cheap belt-and-suspenders for cursor payloads written by older clients).
    """
    if isinstance(value, datetime):
        return value
    s = value.replace('Z', '+00:00') if value.endswith('Z') else value
    return datetime.fromisoformat(s)


def _event_row(row) -> dict:
    """Coerce an asyncpg event Record into an EventOut-ready dict.

    asyncpg returns the jsonb ``properties`` column as either a dict (when
    ``init_pool`` registers a jsonb decoder) or as a JSON string. The pool
    in api.db.py does not register a custom codec, so be defensive.
    """
    d = dict(row)
    props = d.get('properties')
    if isinstance(props, str):
        try:
            d['properties'] = json.loads(props) if props else {}
        except json.JSONDecodeError:
            d['properties'] = {}
    elif props is None:
        d['properties'] = {}
    return d


_TOOL_EVENT_ROW_KEYS = {
    'id', 'occurred_at', 'event_type', 'user_id', 'user_email', 'properties',
}


def _event_row_str(row) -> dict:
    """Same as ``_event_row`` but coerces UUID columns to strings AND
    projects to ToolEventRow's declared field set.

    The projection step is defensive: real SELECT statements only return
    the listed columns, but tests can hand us asyncpg-Record-like dicts
    with extra keys (e.g. when a single fixture row is reused across
    multiple SELECTs in FakeConnection). ``ToolEventRow`` uses
    ``extra='forbid'`` per SP-10, so silently dropping unknown keys here
    keeps the model strict in production while remaining test-friendly.
    """
    d = _event_row(row)
    if 'id' in d and d['id'] is not None:
        d['id'] = str(d['id'])
    if 'user_id' in d and d['user_id'] is not None:
        d['user_id'] = str(d['user_id'])
    dropped = set(d) - _TOOL_EVENT_ROW_KEYS
    if dropped:
        # In production all SELECTs project the canonical column set, so
        # extra keys here almost always mean a query was widened without
        # updating ToolEventRow — surface at WARNING so prod logs catch
        # the drift instead of swallowing it at DEBUG (api/01 L-8).
        logger.warning(
            '_event_row_str dropped unexpected keys: %s', sorted(dropped),
        )
    return {k: d[k] for k in _TOOL_EVENT_ROW_KEYS if k in d}
