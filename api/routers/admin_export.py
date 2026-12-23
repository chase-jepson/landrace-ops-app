"""Admin streaming CSV export router (Plan 33-18 Task 1, hardened in Phase 35).

Six resources are exportable:

  GET /api/admin/export/events
  GET /api/admin/export/errors
  GET /api/admin/export/users
  GET /api/admin/export/runs       (comparison_runs)
  GET /api/admin/export/audit      (admin_audit_log)
  GET /api/admin/export/alerts     (alert_conditions_state — current state)

This module fetches rows through a server-side cursor and writes
them with Python's ``csv.writer``, prepending a single quote to any
cell that begins with a spreadsheet formula character. The hard ``LIMIT 100000`` per
resource is preserved (T-32-18-06).

Auth: every route depends on ``api.auth.require_admin`` (two-tier JWT/role
check from Plan 33-09). FastAPI re-verifies the JWT even though the Next.js
proxy already filtered on session presence — defense in depth (D-11).

Schema notes:
  - ``events`` / ``errors`` use ``occurred_at`` (NOT ``created_at`` — see
    migration 20260424001000).
  - ``comparison_runs`` has ``created_at / started_at / completed_at`` only;
    ``queued_at`` and ``total_ms`` from the plan template do not exist.
  - ``admin_audit_log`` uses ``before_snapshot / after_snapshot`` (NOT
    ``before_state / after_state`` from the plan template).
  - ``alert_conditions_state`` has ``last_payload`` (per Phase 33-13/16/17
    drift fixes) — NOT ``context``.
"""
from __future__ import annotations

import csv
import io
import json
from datetime import datetime
from collections.abc import Awaitable, Callable

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from api.auth import AdminUser, require_admin
from api.db import get_pool
from api.services.admin_audit import record_admin_get


router = APIRouter(
    prefix='/api/admin/export',
    tags=['admin'],
    dependencies=[Depends(require_admin)],
)


# Server-side cursor batch size. 1000 is a reasonable trade-off between
# round-trip count and per-batch memory.
_FETCH_BATCH = 1000

# Characters that trigger spreadsheet formula evaluation.
_FORMULA_TRIGGERS = ('=', '+', '-', '@', '\t', '\r')


# ---------------------------------------------------------------------------
# Resource registry
# ---------------------------------------------------------------------------
#
# Every resource maps to (sql, args_builder, columns). The SQL is a plain
# ``SELECT`` (no COPY wrapping) so we can route results through the cursor.
# ``columns`` lists the CSV header in display order; the column names match
# the SELECT-list aliases.

ArgsBuilder = Callable[[datetime | None, datetime | None], list]


def _date_range_args(
    from_dt: datetime | None, to_dt: datetime | None
) -> list:
    """Two positional args for the ``$1`` / ``$2`` date filters."""
    return [from_dt, to_dt]


def _no_args(_from: datetime | None, _to: datetime | None) -> list:
    return []


_EVENTS_SQL = """
    SELECT id,
           occurred_at,
           surface,
           event_type,
           user_id,
           session_id,
           properties::text AS properties
      FROM public.events
     WHERE ($1::timestamptz IS NULL OR occurred_at >= $1)
       AND ($2::timestamptz IS NULL OR occurred_at < $2)
     ORDER BY occurred_at DESC
     LIMIT 100000
"""
_EVENTS_COLS = (
    'id', 'occurred_at', 'surface', 'event_type',
    'user_id', 'session_id', 'properties',
)

_ERRORS_SQL = """
    SELECT id,
           occurred_at,
           level,
           surface,
           route,
           user_id,
           session_id,
           message,
           stack
      FROM public.errors
     WHERE ($1::timestamptz IS NULL OR occurred_at >= $1)
       AND ($2::timestamptz IS NULL OR occurred_at < $2)
     ORDER BY occurred_at DESC
     LIMIT 100000
"""
_ERRORS_COLS = (
    'id', 'occurred_at', 'level', 'surface', 'route',
    'user_id', 'session_id', 'message', 'stack',
)

_USERS_SQL = """
    SELECT u.id,
           u.email,
           u.created_at,
           p.display_name,
           p.role,
           p.theme,
           p.home_dispensary_id
      FROM auth.users u
      LEFT JOIN public.user_profiles p ON p.user_id = u.id
     WHERE ($1::timestamptz IS NULL OR u.created_at >= $1)
       AND ($2::timestamptz IS NULL OR u.created_at < $2)
     ORDER BY u.created_at DESC
     LIMIT 100000
"""
_USERS_COLS = (
    'id', 'email', 'created_at', 'display_name',
    'role', 'theme', 'home_dispensary_id',
)

_RUNS_SQL = """
    SELECT id,
           user_id,
           home_dispensary_id,
           status,
           tier,
           rubric_version,
           competitors_read,
           competitors_total,
           error_code,
           created_at,
           started_at,
           completed_at
      FROM public.comparison_runs
     WHERE ($1::timestamptz IS NULL OR created_at >= $1)
       AND ($2::timestamptz IS NULL OR created_at < $2)
     ORDER BY created_at DESC
     LIMIT 100000
"""
_RUNS_COLS = (
    'id', 'user_id', 'home_dispensary_id', 'status', 'tier',
    'rubric_version', 'competitors_read', 'competitors_total',
    'error_code', 'created_at', 'started_at', 'completed_at',
)

_AUDIT_SQL = """
    SELECT id,
           actor_user_id,
           route,
           verb,
           target_id,
           response_status,
           duration_ms,
           occurred_at,
           before_snapshot::text AS before_snapshot,
           after_snapshot::text  AS after_snapshot
      FROM public.admin_audit_log
     WHERE ($1::timestamptz IS NULL OR occurred_at >= $1)
       AND ($2::timestamptz IS NULL OR occurred_at < $2)
     ORDER BY occurred_at DESC
     LIMIT 100000
"""
_AUDIT_COLS = (
    'id', 'actor_user_id', 'route', 'verb', 'target_id',
    'response_status', 'duration_ms', 'occurred_at',
    'before_snapshot', 'after_snapshot',
)

_ALERTS_SQL = """
    SELECT condition_key,
           currently_firing,
           last_fired_at,
           last_checked_at,
           last_payload::text AS last_payload
      FROM public.alert_conditions_state
     ORDER BY last_fired_at DESC NULLS LAST
     LIMIT 100000
"""
_ALERTS_COLS = (
    'condition_key', 'currently_firing', 'last_fired_at',
    'last_checked_at', 'last_payload',
)


RESOURCE_QUERIES: dict[str, tuple[str, ArgsBuilder, tuple[str, ...]]] = {
    'events': (_EVENTS_SQL, _date_range_args, _EVENTS_COLS),
    'errors': (_ERRORS_SQL, _date_range_args, _ERRORS_COLS),
    'users':  (_USERS_SQL,  _date_range_args, _USERS_COLS),
    'runs':   (_RUNS_SQL,   _date_range_args, _RUNS_COLS),
    'audit':  (_AUDIT_SQL,  _date_range_args, _AUDIT_COLS),
    'alerts': (_ALERTS_SQL, _no_args,         _ALERTS_COLS),
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _parse_iso(value: str | None) -> datetime | None:
    """Parse an ISO-8601 string to datetime; return None on empty/invalid."""
    if not value:
        return None
    s = value.replace('Z', '+00:00') if value.endswith('Z') else value
    try:
        return datetime.fromisoformat(s)
    except ValueError as e:
        raise HTTPException(400, {'error': f'invalid_iso8601: {e}'}) from e


def _filename(resource: str, from_dt: datetime | None, to_dt: datetime | None) -> str:
    """Build the Content-Disposition filename.

    Pattern: ``{resource}_export[_from][_to_to].csv``. Dates are sliced to
    YYYY-MM-DD so timezone offsets do not bleed into the filename.
    """
    parts = [f'{resource}_export']
    if from_dt is not None:
        parts.append(from_dt.isoformat()[:10])
    if to_dt is not None:
        parts.append('to_' + to_dt.isoformat()[:10])
    return '_'.join(parts) + '.csv'


def _escape_formula(value: object) -> str:
    """Coerce a value to str and prepend ``'`` if Excel would treat it as a formula.

    Phase 35 F-9 mitigation. CSV consumers (Excel, Numbers, Google Sheets)
    auto-evaluate cells beginning with =/+/-/@/\\t/\\r. We prepend a single
    quote — the universally-recognised "treat as text" prefix — so the
    cell renders verbatim instead of executing.
    """
    if value is None:
        return ''
    if isinstance(value, datetime):
        s = value.isoformat()
    elif isinstance(value, (dict, list)):
        s = json.dumps(value, default=str)
    else:
        s = str(value)
    if s and s[0] in _FORMULA_TRIGGERS:
        return "'" + s
    return s


# ---------------------------------------------------------------------------
# Streaming generator
# ---------------------------------------------------------------------------


async def _stream_csv(pool, sql: str, args: list, columns: tuple[str, ...]):
    """Yield CSV bytes one row at a time, formula-escaped.

    Uses an asyncpg server-side cursor so the full result set never lives
    in memory. The Python ``csv.writer`` flushes through a ``StringIO``
    buffer that we reset between rows; this matches what FastAPI's
    StreamingResponse expects (a ``Iterable[bytes]``-yielding async gen).
    """
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(columns)
    yield buf.getvalue().encode('utf-8')
    buf.seek(0)
    buf.truncate(0)

    async with pool.acquire() as conn:
        async with conn.transaction():
            cursor = conn.cursor(sql, *args, prefetch=_FETCH_BATCH)
            async for record in cursor:
                writer.writerow([_escape_formula(record[c]) for c in columns])
                chunk = buf.getvalue()
                buf.seek(0)
                buf.truncate(0)
                if chunk:
                    yield chunk.encode('utf-8')


# ---------------------------------------------------------------------------
# Route
# ---------------------------------------------------------------------------


@router.get('/{resource}')
async def export_resource(
    resource: str,
    request: Request,
    pool=Depends(get_pool),
    admin: AdminUser = Depends(require_admin),
) -> StreamingResponse:
    """Stream one resource as CSV.

    Path param ``resource`` MUST be one of the keys in ``RESOURCE_QUERIES`` —
    any other value returns 400 (T-32-18-02). Filter args ``from`` and ``to``
    are parsed as ISO-8601 timestamps and passed positionally to asyncpg
    (T-32-18-03).

    an audit row is written before the stream starts so a
    revoked-admin investigation can answer "what data did this user
    pull?" even when the export aborts mid-stream.
    """
    entry = RESOURCE_QUERIES.get(resource)
    if entry is None:
        raise HTTPException(400, {'error': 'unknown_resource', 'resource': resource})
    sql, args_builder, columns = entry

    qp = request.query_params
    from_dt = _parse_iso(qp.get('from'))
    to_dt = _parse_iso(qp.get('to'))
    args = args_builder(from_dt, to_dt)

    await record_admin_get(
        pool,
        actor_user_id=admin.id,
        route=f'/api/admin/export/{resource}',
        target_id=resource,
        request_body={
            'from': from_dt.isoformat() if from_dt else None,
            'to': to_dt.isoformat() if to_dt else None,
        },
    )

    filename = _filename(resource, from_dt, to_dt)
    headers = {
        'Content-Disposition': f'attachment; filename="{filename}"',
        'Cache-Control': 'no-store',
    }
    return StreamingResponse(
        _stream_csv(pool, sql, args, columns),
        media_type='text/csv',
        headers=headers,
    )


__all__ = ['router', 'RESOURCE_QUERIES']
