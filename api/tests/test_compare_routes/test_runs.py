"""Tests for POST /api/compare/runs + GET /api/compare/runs/{run_id}.

Covers (Market Scan is free as of 2026-06-17 - every run enqueues immediately,
status='paid', no Stripe handoff):
  - Every run: status='paid' + task enqueued + checkout_url=None.
  - Invalid parse_id (not found, expired) → 400.
  - Cross-tenant: other-user run → 404 (not 403).
  - Teaser payload on in-progress free-tier runs.
  - D-33 home-store swap guard: in-flight paid run on a different home blocks
    new-run creation (409); completed prior run allows new home (200).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from api.tests.test_compare_routes._helpers import TEST_USER_ID, auth_headers, new_uuid


def _make_parse_row(user_id: str = TEST_USER_ID) -> dict:
    """Return a valid (unexpired, user-owned) csv_parses row."""
    return {
        'id': new_uuid(),
        'user_id': user_id,
        'menu_json': '{}',
        'expires_at': datetime.now(timezone.utc) + timedelta(hours=1),
    }


class _ScriptedConn:
    """FakeConnection that returns pre-scripted rows from a queue of responses.

    The compare runs route makes 3 or 4 fetchrow/fetchval calls in sequence
    (swap guard → parse lookup → prior paid count → insert). A simple
    fetch_rows/fetchval_value pair is not enough to discriminate them. This
    helper lets each test feed an explicit response queue.
    """

    def __init__(self) -> None:
        self.fetchrow_queue: list = []
        self.fetchval_queue: list = []
        self.executes: list[tuple[str, tuple]] = []
        self.sql_log: list[tuple[str, tuple]] = []

    async def fetchrow(self, sql: str, *args) -> dict | None:
        self.sql_log.append((sql, args))
        if not self.fetchrow_queue:
            return None
        return self.fetchrow_queue.pop(0)

    async def fetchval(self, sql: str, *args):
        self.sql_log.append((sql, args))
        if not self.fetchval_queue:
            return 0
        return self.fetchval_queue.pop(0)

    async def execute(self, sql: str, *args) -> str:
        self.executes.append((sql, args))
        self.sql_log.append((sql, args))
        return 'INSERT 0 1'

    async def fetch(self, sql: str, *args) -> list:
        # Unused by the runs routes — keeps the FakeConnection contract.
        self.sql_log.append((sql, args))
        return []

    def transaction(self):
        """compare.py wraps the run INSERT and
        attempt write in conn.transaction(). No-op for fakes."""

        class _Tx:
            async def __aenter__(self_inner):
                return self_inner

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return _Tx()


def _use_scripted(db_pool, conn: _ScriptedConn) -> None:
    db_pool.conn = conn


def test_create_run_free_teaser_branch(client, db_pool, mocker):
    # Stub the procrastinate task so the test doesn't require a real backend.
    defer_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.services.queue.tasks.run_comparison.defer_async', new=defer_mock)
    # Stub the rubric-version helper to avoid running git in the subprocess.
    mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')
    # Plan 32-11 added the MX + 30-day gate on the free-teaser branch.
    # Mock the gate so this test stays focused on branch selection + deferral
    # behavior; the gate itself is covered by test_free_tier_gate_integration.py.
    async def _gate_ok(*_args, **_kwargs):
        # enforce_free_tier_entry now returns
        # (normalized_email, ip_hash). ip_hash is None when IP_HASH_PEPPER
        # is unset (default in tests).
        return 'op@example.com', None

    mocker.patch('api.routers.compare.enforce_free_tier_entry', new=_gate_ok)
    mocker.patch('api.routers.compare.record_free_tier_attempt', new=mocker.AsyncMock())

    parse_row = _make_parse_row()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [
        None,       # D-33 swap guard → no in-flight run
        parse_row,  # parse lookup → ok
    ]
    conn.fetchval_queue = [0]  # prior paid run count → 0 (free tier)
    _use_scripted(db_pool, conn)

    resp = client.post(
        '/api/compare/runs',
        json={
            'home_dispensary_id': 'disp_abc',
            'parse_id': parse_row['id'],
            'email': 'op@example.com',
        },
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['status'] == 'paid'
    assert body['checkout_url'] is None
    # Exactly one INSERT into comparison_runs.
    inserts = [sql for sql, _ in conn.executes if 'INSERT INTO comparison_runs' in sql]
    assert len(inserts) == 1
    # Procrastinate task deferred.
    assert defer_mock.await_count == 1
    assert defer_mock.await_args.kwargs.get('run_id') == body['run_id']


def test_create_run_repeat_run_still_free(client, db_pool, mocker):
    # Market Scan is free (2026-06-17): a repeat run (one that would formerly
    # have routed to Stripe) now also enqueues immediately and returns
    # status='paid' with no checkout_url. There is no paid/pending branch.
    defer_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.services.queue.tasks.run_comparison.defer_async', new=defer_mock)
    mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')

    async def _gate_ok(*_args, **_kwargs):
        return 'op@example.com', None

    mocker.patch('api.routers.compare.enforce_free_tier_entry', new=_gate_ok)
    mocker.patch('api.routers.compare.record_free_tier_attempt', new=mocker.AsyncMock())

    parse_row = _make_parse_row()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [
        None,       # swap guard
        parse_row,  # parse lookup
    ]
    _use_scripted(db_pool, conn)

    resp = client.post(
        '/api/compare/runs',
        json={
            'home_dispensary_id': 'disp_abc',
            'parse_id': parse_row['id'],
            'email': 'op@example.com',
        },
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['status'] == 'paid'
    assert body['checkout_url'] is None
    # Every run is enqueued immediately now.
    assert defer_mock.await_count == 1


def test_create_run_invalid_parse_id(client, db_pool, mocker):
    mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')
    conn = _ScriptedConn()
    conn.fetchrow_queue = [
        None,  # swap guard — no in-flight
        None,  # parse lookup — missing
    ]
    _use_scripted(db_pool, conn)

    resp = client.post(
        '/api/compare/runs',
        json={
            'home_dispensary_id': 'disp_x',
            'parse_id': new_uuid(),
            'email': 'op@example.com',
        },
        headers=auth_headers(),
    )
    assert resp.status_code == 400
    assert resp.json()['detail']['code'] == 'invalid_parse_id'
    assert resp.json()['detail']['error'] == 'parse_not_found'


def test_create_run_expired_parse_id(client, db_pool, mocker):
    mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')
    expired = {
        'id': new_uuid(),
        'user_id': TEST_USER_ID,
        'menu_json': '{}',
        'expires_at': datetime.now(timezone.utc) - timedelta(minutes=1),
    }
    conn = _ScriptedConn()
    conn.fetchrow_queue = [None, expired]
    _use_scripted(db_pool, conn)

    resp = client.post(
        '/api/compare/runs',
        json={
            'home_dispensary_id': 'disp_x',
            'parse_id': expired['id'],
            'email': 'op@example.com',
        },
        headers=auth_headers(),
    )
    assert resp.status_code == 400
    assert resp.json()['detail']['error'] == 'parse_expired'


def test_get_run_own_run(client, db_pool):
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [{
        'id': run_id,
        'status': 'reading',
        'tier': 'paid',
        'competitors_read': 3,
        'competitors_total': 20,
        'teaser_score': None,
        'full_report_json': None,
    }]
    _use_scripted(db_pool, conn)
    resp = client.get(f'/api/compare/runs/{run_id}', headers=auth_headers())
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['run_id'] == run_id
    assert body['status'] == 'reading'
    assert body['is_paid'] is True
    assert body['competitors_completed'] == 3
    assert body['total_competitors'] == 20
    assert body['report_url'] is None  # only set when status='completed'


def test_get_run_other_user_returns_404(client, db_pool):
    # FakePool returns no row for user-id-filtered SELECT → 404 (not 403).
    # This test depends on the fact that route SQL filters user_id; when the
    # FakeConnection queue is empty, fetchrow returns None → route returns 404.
    conn = _ScriptedConn()
    conn.fetchrow_queue = []  # no row match
    _use_scripted(db_pool, conn)

    resp = client.get(f'/api/compare/runs/{new_uuid()}', headers=auth_headers())
    assert resp.status_code == 404
    # Confirms we don't leak existence — error is 'run_not_found', not 'forbidden'.
    assert resp.json()['detail']['error'] == 'run_not_found'


def test_get_run_teaser_for_non_paid(client, db_pool):
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [{
        'id': run_id,
        'status': 'completed',
        'tier': 'free',
        'competitors_read': 20,
        'competitors_total': 20,
        'teaser_score': 72.5,
        'full_report_json': None,
    }]
    _use_scripted(db_pool, conn)
    resp = client.get(f'/api/compare/runs/{run_id}', headers=auth_headers())
    assert resp.status_code == 200
    body = resp.json()
    assert body['is_paid'] is False
    assert body['teaser'] is not None
    assert body['teaser']['locked_dim_count'] == 8
    assert body['teaser']['overall_score'] == 72.5


# ---------------------------------------------------------------------------
# D-33 — home-store swap guard at the API layer
# ---------------------------------------------------------------------------


def test_create_run_blocks_home_store_swap(client, db_pool, mocker):
    """D-33: an in-flight paid run on home_A blocks a new run against home_B.

    No INSERT into comparison_runs and no procrastinate deferral should occur.
    """
    defer_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.services.queue.tasks.run_comparison.defer_async', new=defer_mock)

    conn = _ScriptedConn()
    # First fetchrow — swap guard — finds an in-flight run on home_A.
    conn.fetchrow_queue = [{
        'id': uuid.UUID(new_uuid()),
        'home_dispensary_id': 'home_A',
    }]
    _use_scripted(db_pool, conn)

    resp = client.post(
        '/api/compare/runs',
        json={
            'home_dispensary_id': 'home_B',
            'parse_id': new_uuid(),
            'email': 'op@example.com',
        },
        headers=auth_headers(),
    )
    assert resp.status_code == 409
    detail = resp.json()['detail']
    assert detail['error'] == 'home_store_swap_blocked'
    assert detail['code'] == 'home_store_swap_blocked'
    # No INSERT — the swap guard runs BEFORE we touch parse state.
    assert not any('INSERT INTO comparison_runs' in sql for sql, _ in conn.executes)
    # No task deferral.
    assert defer_mock.await_count == 0


def test_create_run_allows_home_store_swap_after_completion(client, db_pool, mocker):
    """D-33: a prior run that's 'completed' (not in-flight) does NOT block."""
    defer_mock = mocker.AsyncMock(return_value=None)
    mocker.patch('api.services.queue.tasks.run_comparison.defer_async', new=defer_mock)
    mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')

    async def _gate_ok(*_args, **_kwargs):
        return 'op@example.com', None

    mocker.patch('api.routers.compare.enforce_free_tier_entry', new=_gate_ok)
    mocker.patch('api.routers.compare.record_free_tier_attempt', new=mocker.AsyncMock())

    parse_row = _make_parse_row()
    conn = _ScriptedConn()
    # Swap guard returns None because SQL filters on in-flight statuses only.
    # Parse lookup returns the valid row.
    conn.fetchrow_queue = [None, parse_row]
    _use_scripted(db_pool, conn)

    resp = client.post(
        '/api/compare/runs',
        json={
            'home_dispensary_id': 'home_B',
            'parse_id': parse_row['id'],
            'email': 'op@example.com',
        },
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    # Market Scan is free: enqueues immediately, status='paid', no checkout.
    body = resp.json()
    assert body['status'] == 'paid'
    assert body['checkout_url'] is None
    assert defer_mock.await_count == 1


def test_create_run_requires_auth(client):
    resp = client.post(
        '/api/compare/runs',
        json={
            'home_dispensary_id': 'x',
            'parse_id': new_uuid(),
            'email': 'op@example.com',
        },
    )
    assert resp.status_code == 401
