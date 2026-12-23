"""Endpoint shape tests for /api/admin/* (Plan 33-09).

These tests use ``admin_client`` (override require_admin) so the route
handlers run without exercising the auth gate — gate coverage lives in
``test_auth.py``. Each test populates the FakeConnection with the rows
the handler should return and asserts on the response shape.

Routes covered:
  - GET /api/admin/kpis
  - GET /api/admin/events  (list + filter + pagination boundary)
  - GET /api/admin/errors
  - GET /api/admin/audit
  - GET /api/admin/users
"""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import uuid4


# ---------------------------------------------------------------------------
# GET /api/admin/kpis
# ---------------------------------------------------------------------------


def test_kpis_returns_all_seven_fields(admin_client):
    c, db_pool = admin_client
    row = {
        'today_events': 7,
        'errors_24h': 2,
        'active_users_24h': 3,
        'signups_today': 1,
        'revenue_today_cents': 999,
        'runs_today': 4,
        'lessons_today': 6,
    }
    # FakeConnection.fetchrow returns the first entry of fetch_rows; load it.
    db_pool.conn.fetch_rows = [row]

    resp = c.get('/api/admin/kpis')
    assert resp.status_code == 200
    body = resp.json()
    assert set(body.keys()) == set(row.keys())
    assert body['today_events'] == 7
    assert body['revenue_today_cents'] == 999


# ---------------------------------------------------------------------------
# GET /api/admin/events
# ---------------------------------------------------------------------------


def _make_event_row(**overrides) -> dict:
    base = {
        'id': uuid4(),
        'occurred_at': datetime.now(timezone.utc),
        'surface': 'web-next',
        'event_type': 'login',
        'user_id': None,
        'session_id': uuid4(),
        'properties': {},
    }
    base.update(overrides)
    return base


def test_events_list_under_limit_no_more(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [_make_event_row() for _ in range(3)]

    resp = c.get('/api/admin/events?limit=10')
    assert resp.status_code == 200
    body = resp.json()
    assert body['has_more'] is False
    assert body['next_cursor'] is None
    assert len(body['items']) == 3


def test_events_list_at_limit_emits_cursor(admin_client):
    """When fetch returns limit+1 rows, has_more=True and cursor is set."""
    c, db_pool = admin_client
    # limit=2 → handler asks for 3; fake returns 3 → has_more.
    db_pool.conn.fetch_rows = [_make_event_row() for _ in range(3)]

    resp = c.get('/api/admin/events?limit=2')
    assert resp.status_code == 200
    body = resp.json()
    assert body['has_more'] is True
    assert body['next_cursor'] is not None
    assert len(body['items']) == 2


def test_events_filter_appends_params(admin_client):
    """event_type + surface filters add WHERE clauses with positional params."""
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []

    resp = c.get('/api/admin/events?event_type=signup&surface=web-next')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    args = db_pool.conn.last_args
    assert 'event_type =' in sql
    assert 'surface =' in sql
    # Both filter values should appear in the positional args list.
    assert 'signup' in args
    assert 'web-next' in args


def test_events_string_properties_are_decoded(admin_client):
    """asyncpg without a jsonb codec returns str — handler must json.loads it."""
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [
        _make_event_row(properties='{"foo": "bar"}'),
    ]

    resp = c.get('/api/admin/events?limit=10')
    assert resp.status_code == 200
    body = resp.json()
    assert body['items'][0]['properties'] == {'foo': 'bar'}


def test_events_invalid_property_string_falls_back_to_empty(admin_client):
    """Unparseable jsonb string → empty dict (defensive, never 500)."""
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [_make_event_row(properties='not-json{{')]

    resp = c.get('/api/admin/events?limit=10')
    assert resp.status_code == 200
    assert resp.json()['items'][0]['properties'] == {}


def test_events_limit_clamped_above_max(admin_client):
    """Query.limit=ge=1, le=200 — 500 returns 422."""
    c, _ = admin_client
    resp = c.get('/api/admin/events?limit=500')
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# GET /api/admin/errors
# ---------------------------------------------------------------------------


def _make_error_row(**overrides) -> dict:
    base = {
        'id': uuid4(),
        'occurred_at': datetime.now(timezone.utc),
        'level': 'error',
        'surface': 'api',
        'route': '/api/foo',
        'message': 'boom',
        'user_id': None,
    }
    base.update(overrides)
    return base


def test_errors_list_basic(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [_make_error_row(), _make_error_row(level='warn')]

    resp = c.get('/api/admin/errors')
    assert resp.status_code == 200
    body = resp.json()
    assert len(body['items']) == 2
    assert body['items'][0]['level'] == 'error'
    assert body['items'][1]['level'] == 'warn'


def test_errors_level_filter(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []

    resp = c.get('/api/admin/errors?level=fatal&search=timeout')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    args = db_pool.conn.last_args
    assert 'level =' in sql
    assert 'plainto_tsquery' in sql
    assert 'fatal' in args
    assert 'timeout' in args


# ---------------------------------------------------------------------------
# GET /api/admin/audit
# ---------------------------------------------------------------------------


def _make_audit_row(**overrides) -> dict:
    base = {
        'id': uuid4(),
        'occurred_at': datetime.now(timezone.utc),
        'actor_user_id': uuid4(),
        'route': '/api/admin/runs/abc/refund',
        'verb': 'POST',
        'target_id': 'abc',
        'response_status': 200,
        'duration_ms': 142,
    }
    base.update(overrides)
    return base


def test_audit_list_basic(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [_make_audit_row()]

    resp = c.get('/api/admin/audit')
    assert resp.status_code == 200
    body = resp.json()
    assert len(body['items']) == 1
    assert body['items'][0]['verb'] == 'POST'
    assert body['items'][0]['response_status'] == 200


def test_audit_actor_filter(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []
    actor_id = '11111111-1111-1111-1111-111111111111'

    resp = c.get(f'/api/admin/audit?actor_user_id={actor_id}&route=/api/admin/runs/abc/refund')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    args = db_pool.conn.last_args
    assert 'actor_user_id =' in sql
    assert 'route =' in sql
    assert actor_id in args
    assert '/api/admin/runs/abc/refund' in args


# ---------------------------------------------------------------------------
# GET /api/admin/users
# ---------------------------------------------------------------------------


def _make_user_row(**overrides) -> dict:
    # Wave 10 (ECC database/M-9): /api/admin/users now reads from
    # public.user_metrics, so every row carries the three derived
    # columns (last_active_at, tools_used, total_spend_cents) in
    # addition to the original 33-09 fields.
    base = {
        'user_id': uuid4(),
        'email': 'op@example.com',
        'display_name': 'Op One',
        'role': 'operator',
        'created_at': datetime.now(timezone.utc),
        'last_active_at': datetime.now(timezone.utc),
        'tools_used': ['web-next'],
        'total_spend_cents': 0,
    }
    base.update(overrides)
    return base


def test_users_list_basic(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [
        _make_user_row(),
        _make_user_row(email='admin@example.com', role='admin'),
    ]

    resp = c.get('/api/admin/users')
    assert resp.status_code == 200
    body = resp.json()
    assert len(body['items']) == 2
    assert body['items'][1]['role'] == 'admin'


def test_users_search_uses_ilike(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []

    resp = c.get('/api/admin/users?search=admin')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    args = db_pool.conn.last_args
    assert 'ILIKE' in sql
    # Search term wrapped with % wildcards.
    assert any('%admin%' == a for a in args)


def test_users_role_filter(admin_client):
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []

    resp = c.get('/api/admin/users?role=admin')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    args = db_pool.conn.last_args
    # Wave 10: filter is now ``um.role`` (user_metrics) not ``p.role``.
    assert 'um.role =' in sql
    assert 'admin' in args


def test_users_reads_from_user_metrics(admin_client):
    """Wave 10 (ECC database/M-9): the SELECT must hit public.user_metrics
    directly — no JOIN against auth.users / user_profiles / events / payments
    in the hot path. This is the whole point of the precompute table.
    """
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [_make_user_row()]
    resp = c.get('/api/admin/users')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    assert 'public.user_metrics' in sql
    # The handler must NOT recreate the old four-way JOIN.
    assert 'auth.users' not in sql
    assert 'public.user_profiles' not in sql
    assert 'public.events' not in sql
    assert 'public.payments' not in sql


def test_users_returns_derived_metrics_columns(admin_client):
    """The response body carries last_active_at + tools_used + total_spend_cents."""
    c, db_pool = admin_client
    now = datetime.now(timezone.utc)
    db_pool.conn.fetch_rows = [
        _make_user_row(
            last_active_at=now,
            tools_used=['web-next', 'training'],
            total_spend_cents=4200,
        )
    ]
    resp = c.get('/api/admin/users')
    assert resp.status_code == 200
    item = resp.json()['items'][0]
    assert item['last_active_at'] is not None
    assert item['tools_used'] == ['web-next', 'training']
    assert item['total_spend_cents'] == 4200


def test_users_signup_window_filter(admin_client):
    """signup_from / signup_to clamp the SELECT to a date window."""
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []
    resp = c.get(
        '/api/admin/users'
        '?signup_from=2026-01-01T00:00:00Z'
        '&signup_to=2026-02-01T00:00:00Z'
    )
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    assert 'um.signup_at >=' in sql
    assert 'um.signup_at <' in sql


def test_users_pagination_emits_cursor(admin_client):
    """limit+1 rows → has_more True + cursor based on last user_id."""
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = [_make_user_row() for _ in range(3)]

    resp = c.get('/api/admin/users?limit=2')
    assert resp.status_code == 200
    body = resp.json()
    assert body['has_more'] is True
    assert body['next_cursor'] is not None
    assert len(body['items']) == 2


# ---------------------------------------------------------------------------
# GET /api/admin/tools (Plan 33-16)
# ---------------------------------------------------------------------------


def test_tools_rejects_unknown_tool(admin_client):
    """Tool name is constrained to the four allowed values via regex."""
    c, _ = admin_client
    resp = c.get('/api/admin/tools?tool=bogus')
    # 422 from FastAPI/Pydantic regex validation.
    assert resp.status_code == 422


def test_tools_compare_returns_kpis_and_recent(admin_client):
    """Happy path: handler returns tool name + KPI counts + recent items.

    FakeConnection returns the same rows for every fetch() call, so each
    fixture row is a SUPERSET of both readers' expected keys: the KPI
    loop reads ``event_type`` + ``c``, while the recent loop ingests the
    full ToolEventRow shape (id/occurred_at/event_type/user_id/properties).
    The handler's ``_event_row_str`` projects the recent path's input down
    to the 5 declared keys so the extra ``c`` doesn't trip extra='forbid'.
    """
    c, db_pool = admin_client
    now = datetime.now(timezone.utc)
    db_pool.conn.fetch_rows = [
        {
            'id': uuid4(),
            'occurred_at': now,
            'event_type': 'run_started',
            'user_id': None,
            'properties': {},
            'c': 7,
        },
        {
            'id': uuid4(),
            'occurred_at': now,
            'event_type': 'run_completed',
            'user_id': None,
            'properties': {},
            'c': 3,
        },
    ]

    resp = c.get('/api/admin/tools?tool=compare')
    assert resp.status_code == 200
    body = resp.json()
    assert body['tool'] == 'compare'
    assert body['kpis']['run_started'] == 7
    assert body['kpis']['run_completed'] == 3
    assert len(body['recent']) == 2
    assert body['recent'][0]['event_type'] in ('run_started', 'run_completed')


def test_tools_uses_surface_filter(admin_client):
    """The handler should pass the per-tool surface array as $1."""
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []
    resp = c.get('/api/admin/tools?tool=training')
    assert resp.status_code == 200
    # Last fetch was the recent_sql; first arg is the surface array.
    args = db_pool.conn.sql_log[-1][1]
    assert args[0] == ['training', 'fastapi']


def test_event_row_str_logs_dropped_keys_at_warning(caplog):
    """api/01 L-8: silently dropping unexpected keys masked schema drift in
    prod logs. The drop is now logged at WARNING so SELECT widening that
    forgets to extend ``ToolEventRow`` shows up in operator dashboards.
    """
    # Arrange
    import logging

    from api.routers.admin import _event_row_str

    row = {
        'id': '00000000-0000-0000-0000-000000000001',
        'occurred_at': datetime.now(timezone.utc),
        'event_type': 'login',
        'user_id': None,
        'properties': {},
        # extra columns that should be dropped + flagged.
        'surprise_one': 1,
        'surprise_two': 'hi',
    }

    # Act
    with caplog.at_level(logging.WARNING, logger='api.routers.admin'):
        out = _event_row_str(row)

    # Assert
    assert set(out.keys()) == {
        'id', 'occurred_at', 'event_type', 'user_id', 'properties',
    }
    warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert any(
        '_event_row_str dropped unexpected keys' in r.getMessage()
        and 'surprise_one' in r.getMessage()
        and 'surprise_two' in r.getMessage()
        for r in warnings
    ), f'expected WARNING log with dropped keys, got: {[r.getMessage() for r in warnings]}'


def test_tools_cursor_appends_keyset_clause_via_where_builder(admin_client):
    """api/01 M-1: cursor pagination must build the (occurred_at, id) keyset
    clause through WhereBuilder so placeholder math is declarative.

    The previous implementation hand-rolled `args.append` + interpolated
    `${len(args) - 1}` into the SQL string. After the refactor, the surface
    filter and the cursor predicate both flow through the builder and end
    up at $1 / $2 / $3 with no manual offset math.
    """
    # Arrange
    from api.cursor import encode_cursor

    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []
    cursor_token = encode_cursor(
        {
            'occurred_at': '2026-04-22T12:00:00+00:00',
            'id': '11111111-1111-1111-1111-111111111111',
        }
    )

    # Act
    resp = c.get(f'/api/admin/tools?tool=compare&cursor={cursor_token}')

    # Assert
    assert resp.status_code == 200
    recent_sql, recent_args = db_pool.conn.sql_log[-1]
    # WhereBuilder emitted a single WHERE clause stitched with AND.
    assert 'WHERE e.surface = ANY($1) AND (e.occurred_at, e.id) < ($2, $3::uuid)' in recent_sql
    # Surface filter at $1, cursor (occurred_at, id) at $2/$3.
    assert recent_args[0] == ['comparison-tool', 'fastapi']
    assert recent_args[2] == '11111111-1111-1111-1111-111111111111'


# ---------------------------------------------------------------------------
# GET /api/admin/users/{user_id}/timeline (Plan 33-16)
# ---------------------------------------------------------------------------


def test_user_timeline_404_when_user_missing(admin_client):
    """No matching user_metrics row → 404 with structured error body."""
    c, db_pool = admin_client
    # fetchrow uses the first entry of fetch_rows; leave empty for "no row".
    db_pool.conn.fetch_rows = []

    resp = c.get(
        '/api/admin/users/00000000-0000-0000-0000-000000000999/timeline'
    )
    assert resp.status_code == 404


def test_user_timeline_profile_query_hits_user_metrics(admin_client):
    """Wave 10: the profile header reads from public.user_metrics, not the
    old auth.users + user_profiles + events + payments four-way JOIN."""
    c, db_pool = admin_client
    user_id = '00000000-0000-0000-0000-000000000001'
    now = datetime.now(timezone.utc)
    db_pool.conn.fetch_rows = [
        {
            'id': user_id,
            'email': 'op@example.com',
            'display_name': 'Op One',
            'role': 'operator',
            'signup_at': now,
            'last_active_at': now,
            'tools_used': ['web-next'],
            'total_spend_cents': 1500,
            # superset keys for the runs/payments/events queries that follow
            'status': 'completed',
            'cost_cents': 1000,
            'finished_at': now,
            'occurred_at': now,
            'event_type': 'lesson_completed',
            'user_id': user_id,
            'properties': {},
            'amount_cents': 1500,
            'created_at': now,
        }
    ]
    resp = c.get(f'/api/admin/users/{user_id}/timeline')
    assert resp.status_code == 200
    # The first SQL the handler issues (after the audit insert) is the
    # profile fetch — it must read from user_metrics directly.
    profile_sqls = [
        sql for sql, _ in db_pool.conn.sql_log if 'um.user_id =' in sql
    ]
    assert profile_sqls, 'expected a SELECT against public.user_metrics'
    assert 'public.user_metrics' in profile_sqls[0]


def test_user_timeline_returns_full_360(admin_client):
    """Profile + runs + events all flow through the response."""
    c, db_pool = admin_client
    user_id = '00000000-0000-0000-0000-000000000001'
    now = datetime.now(timezone.utc)

    # FakeConnection returns the same fetch_rows for every fetch and the
    # first row for fetchrow. To handle both, we set fetch_rows to a list
    # whose first entry is the profile (consumed by fetchrow), and whose
    # later fetch() calls also see this same list. We use a richer row shape
    # that satisfies all consumers — extra keys are tolerated by Pydantic
    # *only* via the per-column field access we do in the handler. So we
    # craft a row that's a superset of every reader's expected keys.
    multi_row = {
        # profile keys
        'id': user_id,
        'email': 'op@example.com',
        'display_name': 'Op One',
        'role': 'operator',
        'signup_at': now,
        'last_active_at': now,
        'tools_used': ['web-next', 'fastapi'],
        'total_spend_cents': 1500,
        # comparison_runs keys
        'status': 'completed',
        'cost_cents': 1000,
        'finished_at': now,
        # events keys
        'occurred_at': now,
        'event_type': 'lesson_completed',
        'user_id': user_id,
        'properties': {},
        # payments keys
        'amount_cents': 1500,
        'created_at': now,
    }
    db_pool.conn.fetch_rows = [multi_row]

    resp = c.get(f'/api/admin/users/{user_id}/timeline')
    assert resp.status_code == 200
    body = resp.json()
    assert body['profile']['email'] == 'op@example.com'
    assert body['profile']['total_spend_cents'] == 1500
    # Runs / payments / events all derive from the same fetch_rows list,
    # so each section gets one row in this test setup.
    assert len(body['runs']) == 1
    assert body['runs'][0]['status'] == 'completed'
    assert len(body['payments']) == 1
    # 'lesson_completed' event_type bins into the 'lessons' bucket.
    assert len(body['lessons']) == 1
    assert len(body['events']) == 1


# ---------------------------------------------------------------------------
# Wave 11 — ECC test-coverage M-7. Three uncovered admin sub-routes:
#   (a) GET /api/admin/platform — degrade when procrastinate_jobs is missing
#   (b) GET /api/admin/runs?status=… — verify WHERE-clause status filter
#   (c) GET /api/admin/system — degrade when metrics_hourly is missing
# All three pin behavior the audit recommends but production code does NOT
# yet implement, so they are marked xfail(strict=True) per the Phase 3.3
# fix-pass convention. They flip green the moment the fix lands and fail
# loudly if someone closes the gap silently.
# ---------------------------------------------------------------------------
import asyncpg
import pytest


def test_platform_health_degrades_when_procrastinate_table_missing(
    admin_client, monkeypatch,
) -> None:
    """When ``procrastinate_jobs`` is missing the handler degrades
    gracefully — returns 200 with ``procrastinate_status: "table_missing"``
    and the rest of the payload (db ping, payment webhook)
    still rendered. Wave 14 wrapped the proc query in a try/except.
    """
    c, db_pool = admin_client

    async def _fetch_with_proc_missing(sql: str, *args):
        if 'procrastinate_jobs' in sql:
            raise asyncpg.exceptions.UndefinedTableError(
                'relation "public.procrastinate_jobs" does not exist'
            )
        # Other selects return [] — the test
        # cares about the procrastinate degradation, not the contents
        # of the other sections.
        return []

    monkeypatch.setattr(db_pool.conn, 'fetch', _fetch_with_proc_missing)
    db_pool.conn.fetchval_value = 1  # SELECT 1 ping + stuck_doing fallback
    # Return an empty payment_webhook row so the handler doesn't crash on
    # max(received_at) — fetchrow uses fetch_rows[0].
    db_pool.conn.fetch_rows = [{'latest': None, 'count_24h': 0}]

    resp = c.get('/api/admin/platform')
    assert resp.status_code == 200
    body = resp.json()
    # The whole response still renders.
    assert body['db']['ping_ms'] >= 0
    assert 'payment_webhook' in body
    # The new degraded marker is present.
    assert body.get('procrastinate_status') == 'table_missing'


def test_admin_runs_filters_by_status(admin_client) -> None:
    """``GET /api/admin/runs?status=failed`` appends ``WHERE r.status = $3``
    to the list query and passes ``"failed"`` as a positional arg. Wave 14
    added the optional filter + 422 for unknown statuses.
    """
    c, db_pool = admin_client
    db_pool.conn.fetch_rows = []
    # admin_runs.list_runs also calls fetchval for total — return 0.
    db_pool.conn.fetchval_value = 0

    resp = c.get('/api/admin/runs?status=failed')
    assert resp.status_code == 200
    sql = db_pool.conn.last_sql or ''
    args = db_pool.conn.last_args
    # The new behavior we're locking in:
    assert 'r.status =' in sql or 'status =' in sql
    assert 'failed' in args


def test_admin_runs_rejects_invalid_status(admin_client) -> None:
    """Unknown status values 422 with the allowed set in the response —
    silent zero-row results would mask typos in the admin UI.
    """
    c, _ = admin_client
    resp = c.get('/api/admin/runs?status=bogus')
    assert resp.status_code == 422
    body = resp.json()
    detail = body.get('detail', body)
    assert detail.get('error') == 'invalid_status'
    assert 'failed' in detail.get('allowed', [])


def test_system_overview_degrades_when_metrics_table_missing(
    admin_client, monkeypatch,
) -> None:
    """When ``public.metrics_hourly`` is missing the latency block degrades
    to ``[]`` and the rest of the response (recent_errors, db_size_bytes)
    still serves. Wave 14 wrapped the latency SELECT in a try/except.
    """
    c, db_pool = admin_client

    async def _fetch_with_metrics_missing(sql: str, *args):
        if 'metrics_hourly' in sql:
            raise asyncpg.exceptions.UndefinedTableError(
                'relation "public.metrics_hourly" does not exist'
            )
        # Other selects (errors) return [].
        return []

    monkeypatch.setattr(db_pool.conn, 'fetch', _fetch_with_metrics_missing)
    db_pool.conn.fetchval_value = 1024  # pg_database_size

    resp = c.get('/api/admin/system')
    assert resp.status_code == 200
    body = resp.json()
    # Latency degrades to empty rather than 500'ing the whole response.
    assert body['latency'] == []
    # The other two sections still render.
    assert 'recent_errors' in body
    assert body['db_size_bytes'] == 1024
