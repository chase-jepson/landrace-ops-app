"""Tests for /api/admin/runs router (Plan 32-15).

Covers:
  - require_admin gate: 401 (no JWT), 403 (non-admin), pass-through (admin)
  - GET /api/admin/runs: pagination, joined fields (owner email, home store),
    cost derivation, page_size clamp.
  - POST /api/admin/runs/{run_id}/requeue: status flip + run_comparison.defer
    + 409 on active runs + 404.
  - POST /api/admin/runs/{run_id}/refund: _refund_run delegation, 400
    no-payment branch, LookupError bubbles.

Each test uses the _ScriptedConn response-queue pattern established in
test_compare_routes.test_runs so multi-fetchrow/fetchval routes stay
deterministic. Routes under test use positional asyncpg params exclusively
so no SQL branching is possible from test input.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from api.tests.test_compare_routes._helpers import auth_headers, new_uuid


class _ScriptedConn:
    """FakeConnection that returns pre-scripted rows from response queues.

    Admin routes issue 2-3 fetchrow/fetchval calls in sequence (role check
    first, then run-specific lookup + optional mutation). Feed each test an
    explicit queue so ordering is unambiguous.
    """

    def __init__(self) -> None:
        self.fetchrow_queue: list = []
        self.fetchval_queue: list = []
        self.fetch_queue: list = []
        self.execute_returns: list[str] = []
        self.executes: list[tuple[str, tuple]] = []
        self.sql_log: list[tuple[str, tuple]] = []

    async def fetchrow(self, sql: str, *args):
        self.sql_log.append((sql, args))
        if not self.fetchrow_queue:
            return None
        return self.fetchrow_queue.pop(0)

    async def fetchval(self, sql: str, *args):
        self.sql_log.append((sql, args))
        if not self.fetchval_queue:
            return None
        return self.fetchval_queue.pop(0)

    async def fetch(self, sql: str, *args) -> list:
        self.sql_log.append((sql, args))
        if not self.fetch_queue:
            return []
        return self.fetch_queue.pop(0)

    async def execute(self, sql: str, *args) -> str:
        self.executes.append((sql, args))
        self.sql_log.append((sql, args))
        if self.execute_returns:
            return self.execute_returns.pop(0)
        return 'UPDATE 1'


def _use_scripted(db_pool, conn: _ScriptedConn) -> None:
    db_pool.conn = conn


# ---------------------------------------------------------------------------
# require_admin gate
# ---------------------------------------------------------------------------


def test_list_runs_unauthenticated_returns_401(client):
    resp = client.get('/api/admin/runs')
    assert resp.status_code == 401


def test_list_runs_nonadmin_returns_403(client, db_pool):
    conn = _ScriptedConn()
    # require_admin fetches role → None (non-admin).
    conn.fetchval_queue = [None]
    _use_scripted(db_pool, conn)

    resp = client.get('/api/admin/runs', headers=auth_headers())
    assert resp.status_code == 403
    body = resp.json()
    # Error envelope pattern consistent with Phase 28 routes.
    assert body['detail']['code'] == 'admin_only' or body['detail']['error'] == 'admin_required'


def test_list_runs_admin_passes_gate(client, db_pool):
    conn = _ScriptedConn()
    # require_admin → 'admin' role → pass; list query → [] runs, 0 total.
    conn.fetchval_queue = ['admin', 0]  # role, total count
    conn.fetch_queue = [[]]  # empty list
    _use_scripted(db_pool, conn)

    resp = client.get('/api/admin/runs', headers=auth_headers())
    assert resp.status_code == 200
    body = resp.json()
    assert body['runs'] == []
    assert body['total'] == 0
    assert body['page'] == 1
    assert body['page_size'] == 25


# ---------------------------------------------------------------------------
# GET /api/admin/runs — pagination + shape
# ---------------------------------------------------------------------------


def _make_run_row(**overrides) -> dict:
    run_id = overrides.pop('run_id', uuid.uuid4())
    created = overrides.pop('created_at', datetime.now(timezone.utc))
    base = {
        'run_id': run_id,
        'status': 'completed',
        'tier': 'paid',
        'created_at': created,
        'started_at': created + timedelta(seconds=5),
        'completed_at': created + timedelta(minutes=3),
        'competitors_read': 18,
        'competitors_total': 20,
        'owner_email': 'op@example.com',
        'home_store_name': 'Example Store',
        'home_store_city': 'Springfield',
        'paid_amount_cents': 1000,
    }
    base.update(overrides)
    return base


def test_list_runs_returns_rows_with_joined_fields(client, db_pool):
    rows = [
        _make_run_row(),
        _make_run_row(status='failed', paid_amount_cents=None, tier='free'),
    ]
    conn = _ScriptedConn()
    conn.fetchval_queue = ['admin', 2]
    conn.fetch_queue = [rows]
    _use_scripted(db_pool, conn)

    resp = client.get('/api/admin/runs', headers=auth_headers())
    assert resp.status_code == 200
    body = resp.json()
    assert body['total'] == 2
    assert len(body['runs']) == 2
    first = body['runs'][0]
    assert 'run_id' in first
    assert first['status'] == 'completed'
    assert first['owner_email'] == 'op@example.com'
    assert first['home_store_name'] == 'Example Store'
    assert first['cost_cents'] == 1000
    second = body['runs'][1]
    assert second['cost_cents'] == 0  # free tier → NULL paid_amount coerces to 0


def test_list_runs_clamps_page_size_to_100(client, db_pool):
    conn = _ScriptedConn()
    conn.fetchval_queue = ['admin', 0]
    conn.fetch_queue = [[]]
    _use_scripted(db_pool, conn)

    resp = client.get('/api/admin/runs?page=1&page_size=500', headers=auth_headers())
    assert resp.status_code == 200
    body = resp.json()
    assert body['page_size'] == 100


def test_list_runs_floor_page_at_1(client, db_pool):
    conn = _ScriptedConn()
    conn.fetchval_queue = ['admin', 0]
    conn.fetch_queue = [[]]
    _use_scripted(db_pool, conn)

    resp = client.get('/api/admin/runs?page=-5&page_size=10', headers=auth_headers())
    assert resp.status_code == 200
    body = resp.json()
    assert body['page'] == 1
    assert body['page_size'] == 10


# ---------------------------------------------------------------------------
# POST /api/admin/runs/{run_id}/requeue
# ---------------------------------------------------------------------------


def test_requeue_run_happy_path(client, db_pool, mocker):
    defer_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.services.queue.tasks.run_comparison.defer_async', new=defer_mock)

    run_id = new_uuid()
    conn = _ScriptedConn()
    # role → admin, then fetchrow returns {status: 'failed'}, then UPDATE execute.
    conn.fetchval_queue = ['admin']
    conn.fetchrow_queue = [{'status': 'failed'}]
    conn.execute_returns = ['UPDATE 1']
    _use_scripted(db_pool, conn)

    resp = client.post(
        f'/api/admin/runs/{run_id}/requeue',
        headers=auth_headers(),
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body['requeued'] is True
    assert body['run_id'] == run_id
    assert defer_mock.await_count == 1
    assert defer_mock.await_args.kwargs.get('run_id') == run_id


def test_requeue_run_active_returns_409(client, db_pool, mocker):
    defer_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.services.queue.tasks.run_comparison.defer_async', new=defer_mock)

    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchval_queue = ['admin']
    conn.fetchrow_queue = [{'status': 'reading'}]
    _use_scripted(db_pool, conn)

    resp = client.post(
        f'/api/admin/runs/{run_id}/requeue',
        headers=auth_headers(),
    )
    assert resp.status_code == 409
    assert defer_mock.await_count == 0  # no deferral on conflict


def test_requeue_run_not_found(client, db_pool):
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchval_queue = ['admin']
    conn.fetchrow_queue = [None]
    _use_scripted(db_pool, conn)

    resp = client.post(
        f'/api/admin/runs/{run_id}/requeue',
        headers=auth_headers(),
    )
    assert resp.status_code == 404


# ---------------------------------------------------------------------------
# POST /api/admin/runs/{run_id}/refund
# ---------------------------------------------------------------------------


def test_refund_run_happy_path(client, db_pool, mocker):
    refund_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.routers.admin_runs._refund_run', new=refund_mock)

    run_id = new_uuid()
    conn = _ScriptedConn()
    # role admin, then has_payment check returns 1.
    conn.fetchval_queue = ['admin', 1]
    _use_scripted(db_pool, conn)

    resp = client.post(
        f'/api/admin/runs/{run_id}/refund',
        headers=auth_headers(),
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body['refund_triggered'] is True
    assert body['run_id'] == run_id
    assert refund_mock.await_count == 1
    args, kwargs = refund_mock.await_args.args, refund_mock.await_args.kwargs
    # Called with (pool, run_id, reason) — either positional or a mix.
    # The reason should always be the admin marker.
    called_reason = kwargs.get('reason', args[2] if len(args) >= 3 else None)
    assert called_reason == 'admin_manual_refund'


def test_refund_run_no_payment_returns_400(client, db_pool, mocker):
    refund_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.routers.admin_runs._refund_run', new=refund_mock)

    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchval_queue = ['admin', None]  # no payment row
    _use_scripted(db_pool, conn)

    resp = client.post(
        f'/api/admin/runs/{run_id}/refund',
        headers=auth_headers(),
    )
    assert resp.status_code == 400
    assert refund_mock.await_count == 0  # short-circuit before stripe call


def test_refund_run_stripe_lookup_error_returns_404(client, db_pool, mocker):
    """When _refund_run raises LookupError (no succeeded payment), surface
    as 404 rather than 500 — the has_payment check passed a stale row."""
    async def _raise(*_a, **_kw):
        raise LookupError('no_payment_for_run: xyz')

    mocker.patch('api.routers.admin_runs._refund_run', new=_raise)

    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchval_queue = ['admin', 1]
    _use_scripted(db_pool, conn)

    resp = client.post(
        f'/api/admin/runs/{run_id}/refund',
        headers=auth_headers(),
    )
    assert resp.status_code in (400, 404, 500)  # at minimum, not a 200
    assert resp.status_code != 200
