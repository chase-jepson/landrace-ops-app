"""Endpoint shape tests for /api/admin/export/{resource} (Plan 33-18 Task 1,
hardened in Phase 35 F-9).

The export router used to stream `COPY (...) TO STDOUT WITH CSV HEADER`
directly from Postgres. After the router
fetches rows through a server-side cursor and writes them with Python's
`csv.writer`, prepending a single quote to any cell starting with a
formula trigger (=/+/-/@/tab/cr) so admin CSVs don't execute as
spreadsheet formulas.

Tests use `admin_client` (override require_admin) so the route handler
runs without exercising the auth gate. The auth gate itself is covered
by `test_auth.py`.

Routes covered (every entry in RESOURCE_QUERIES):
  - GET /api/admin/export/events
  - GET /api/admin/export/errors
  - GET /api/admin/export/users
  - GET /api/admin/export/runs
  - GET /api/admin/export/audit
  - GET /api/admin/export/alerts

Plus shape tests:
  - Unknown resource returns 400
  - Filename includes from/to dates when present
  - Header row matches the registered column tuple
  - F-9: cells beginning with =/+/-/@/tab/cr are prefixed with '
"""
from __future__ import annotations

import pytest


@pytest.fixture
def export_client(admin_client):
    """admin_client + a default cursor row sink on the fake connection.

    Tests that want a specific payload set ``conn.cursor_rows = [...]``
    before issuing the request. Each row is a dict whose keys match the
    column aliases in the registered SQL.
    """
    c, db_pool = admin_client
    db_pool.conn.cursor_rows = []
    return c, db_pool


def _read_csv(resp) -> str:
    """Read the streaming text/csv body to a string."""
    return b''.join(resp.iter_bytes()).decode('utf-8')


# ---------------------------------------------------------------------------
# Resource list — every export should round-trip text/csv with the header
# ---------------------------------------------------------------------------


def test_export_events_streams_csv(export_client):
    c, db_pool = export_client
    db_pool.conn.cursor_rows = [
        {
            'id': 'aa',
            'occurred_at': '2026-01-01',
            'surface': 'web-next',
            'event_type': 'signup',
            'user_id': None,
            'session_id': 'bb',
            'properties': '{}',
        }
    ]

    resp = c.get('/api/admin/export/events')
    assert resp.status_code == 200
    assert resp.headers['content-type'].startswith('text/csv')
    body = _read_csv(resp)
    # Header row matches the registered column tuple.
    assert body.startswith(
        'id,occurred_at,surface,event_type,user_id,session_id,properties'
    )
    # record_admin_get fires first and sets last_sql to the
    # audit INSERT. The cursor SQL we care about is in sql_log; pick the
    # entry that contains a SELECT (the export query).
    sql = next(
        (s for s, _ in db_pool.conn.sql_log if 'SELECT' in s.upper()),
        '',
    )
    assert 'public.events' in sql
    # Hard row cap from T-32-18-06: every export query LIMIT 100000.
    assert 'LIMIT 100000' in sql.upper()


def test_export_errors_streams_csv(export_client):
    c, db_pool = export_client
    resp = c.get('/api/admin/export/errors')
    assert resp.status_code == 200
    assert resp.headers['content-type'].startswith('text/csv')
    # record_admin_get fires first and sets last_sql to the
    # audit INSERT. The cursor SQL we care about is in sql_log; pick the
    # entry that contains a SELECT (the export query).
    sql = next(
        (s for s, _ in db_pool.conn.sql_log if 'SELECT' in s.upper()),
        '',
    )
    assert 'public.errors' in sql
    assert 'LIMIT 100000' in sql.upper()


def test_export_users_streams_csv(export_client):
    c, db_pool = export_client
    resp = c.get('/api/admin/export/users')
    assert resp.status_code == 200
    assert resp.headers['content-type'].startswith('text/csv')
    # record_admin_get fires first and sets last_sql to the
    # audit INSERT. The cursor SQL we care about is in sql_log; pick the
    # entry that contains a SELECT (the export query).
    sql = next(
        (s for s, _ in db_pool.conn.sql_log if 'SELECT' in s.upper()),
        '',
    )
    # Users export joins user_profiles to auth.users.
    assert 'auth.users' in sql
    assert 'user_profiles' in sql
    assert 'LIMIT 100000' in sql.upper()


def test_export_runs_streams_csv(export_client):
    c, db_pool = export_client
    resp = c.get('/api/admin/export/runs')
    assert resp.status_code == 200
    assert resp.headers['content-type'].startswith('text/csv')
    # record_admin_get fires first and sets last_sql to the
    # audit INSERT. The cursor SQL we care about is in sql_log; pick the
    # entry that contains a SELECT (the export query).
    sql = next(
        (s for s, _ in db_pool.conn.sql_log if 'SELECT' in s.upper()),
        '',
    )
    assert 'comparison_runs' in sql
    # completed_at is the canonical column (per Phase 33-13 column-drift fix).
    assert 'completed_at' in sql
    assert 'LIMIT 100000' in sql.upper()


def test_export_audit_streams_csv(export_client):
    c, db_pool = export_client
    resp = c.get('/api/admin/export/audit')
    assert resp.status_code == 200
    assert resp.headers['content-type'].startswith('text/csv')
    # record_admin_get fires first and sets last_sql to the
    # audit INSERT. The cursor SQL we care about is in sql_log; pick the
    # entry that contains a SELECT (the export query).
    sql = next(
        (s for s, _ in db_pool.conn.sql_log if 'SELECT' in s.upper()),
        '',
    )
    assert 'admin_audit_log' in sql
    assert 'LIMIT 100000' in sql.upper()


def test_export_alerts_streams_csv(export_client):
    c, db_pool = export_client
    resp = c.get('/api/admin/export/alerts')
    assert resp.status_code == 200
    assert resp.headers['content-type'].startswith('text/csv')
    # record_admin_get fires first and sets last_sql to the
    # audit INSERT. The cursor SQL we care about is in sql_log; pick the
    # entry that contains a SELECT (the export query).
    sql = next(
        (s for s, _ in db_pool.conn.sql_log if 'SELECT' in s.upper()),
        '',
    )
    assert 'alert_conditions_state' in sql
    # alerts is a current-state snapshot, not a time series; still capped.
    assert 'LIMIT 100000' in sql.upper()


# ---------------------------------------------------------------------------
# Filename derivation + filter passthrough
# ---------------------------------------------------------------------------


def test_export_filename_default_no_dates(export_client):
    c, _ = export_client
    resp = c.get('/api/admin/export/events')
    assert resp.status_code == 200
    cd = resp.headers.get('content-disposition', '')
    assert 'attachment' in cd
    assert 'events_export.csv' in cd


def test_export_filename_includes_from_and_to(export_client):
    c, _ = export_client
    resp = c.get(
        '/api/admin/export/events?from=2026-01-01T00:00:00Z'
        '&to=2026-02-01T00:00:00Z'
    )
    assert resp.status_code == 200
    cd = resp.headers.get('content-disposition', '')
    assert 'events_export' in cd
    assert '2026-01-01' in cd
    assert '2026-02-01' in cd
    assert '.csv' in cd


def test_export_filter_args_passed_to_cursor(export_client):
    """from/to are positional asyncpg args; not interpolated into SQL."""
    c, db_pool = export_client
    resp = c.get(
        '/api/admin/export/events?from=2026-01-01T00:00:00Z'
        '&to=2026-02-01T00:00:00Z'
    )
    assert resp.status_code == 200
    # record_admin_get fires first and writes its own SQL
    # entry into sql_log. Pick the cursor (SELECT) entry to inspect its
    # positional args.
    cursor_entry = next(
        ((s, a) for s, a in db_pool.conn.sql_log if 'SELECT' in s.upper()),
        ('', ()),
    )
    sql, args = cursor_entry
    # Two args: from + to, parsed to datetime by the handler.
    assert len(args) >= 2
    # Smoke check: literal date strings are NOT inlined into the SQL body.
    assert "'2026-01-01" not in sql


# ---------------------------------------------------------------------------
# F-9: formula-prefix escaping
# ---------------------------------------------------------------------------


def test_export_escapes_formula_prefixes(export_client):
    """A row whose user-controlled fields begin with =/+/-/@/tab/cr must
    be prefixed with a single quote in the CSV output."""
    c, db_pool = export_client
    db_pool.conn.cursor_rows = [
        {
            'id': 'r1',
            'occurred_at': '2026-01-01',
            'surface': 'web-next',
            'event_type': '=cmd|"/c calc"!A1',  # classic Excel formula attack
            'user_id': None,
            'session_id': '+1234',
            'properties': '@bogus',
        }
    ]
    resp = c.get('/api/admin/export/events')
    assert resp.status_code == 200
    body = _read_csv(resp)
    # Each formula-trigger cell starts with the apostrophe escape.
    # csv.writer will quote cells that contain commas/quotes, so check for
    # the apostrophe immediately after the opening quote OR after a comma.
    assert "'=cmd" in body
    assert "'+1234" in body
    assert "'@bogus" in body


def test_export_passes_through_safe_strings(export_client):
    """Cells that don't begin with a formula trigger pass through unchanged."""
    c, db_pool = export_client
    db_pool.conn.cursor_rows = [
        {
            'id': 'r1',
            'occurred_at': '2026-01-01',
            'surface': 'web-next',
            'event_type': 'signup',
            'user_id': None,
            'session_id': 'sess-abc',
            'properties': '{"key":"value"}',
        }
    ]
    resp = c.get('/api/admin/export/events')
    assert resp.status_code == 200
    body = _read_csv(resp)
    assert 'signup' in body
    assert 'sess-abc' in body
    # No leading apostrophe on benign strings.
    assert "'signup" not in body
    assert "'sess-abc" not in body


# ---------------------------------------------------------------------------
# Unknown resource path
# ---------------------------------------------------------------------------


def test_export_unknown_resource_returns_400(export_client):
    c, _ = export_client
    resp = c.get('/api/admin/export/totally-not-a-thing')
    assert resp.status_code == 400


# ---------------------------------------------------------------------------
# Auth: non-admin / no JWT (real auth path; no admin_client override here).
# ---------------------------------------------------------------------------


def test_export_without_jwt_returns_401(client):
    """Without admin_client override, current_user raises 401 on missing
    Bearer header. require_admin then never gets to its 403 path."""
    resp = client.get('/api/admin/export/events')
    assert resp.status_code == 401
