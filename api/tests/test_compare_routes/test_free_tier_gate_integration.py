"""Integration tests for POST /api/compare/runs free-tier gate (Plan 32-11 Task 2).

Exercises the full request pipeline with the D-29 gate wired in:
  - Email MX fail → 400, no INSERT
  - 30-day gate tripped → 429, no INSERT
  - Happy path → 200 'paid' status + comparison_runs + free_tier_attempts row
  - Repeat run (no paid branch any more) → gate still fires + run enqueued

Tests monkeypatch `validate_email_with_mx` directly — no DNS traffic.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from api.tests.test_compare_routes._helpers import TEST_USER_ID, auth_headers, new_uuid


def _make_parse_row(user_id: str = TEST_USER_ID) -> dict:
    return {
        'id': new_uuid(),
        'user_id': user_id,
        'menu_json': '{}',
        'expires_at': datetime.now(timezone.utc) + timedelta(hours=1),
    }


class _ScriptedConn:
    """Same pattern as test_runs.py — queued fetchrow/fetchval responses.

    Adds `fetchrow_predicate` so the free_tier_gate 30-day SELECT can return a
    different value than the swap guard / parse lookup based on SQL content.
    """

    def __init__(self) -> None:
        self.fetchrow_queue: list = []
        self.fetchrow_overrides: dict[str, list] = {}  # keyed by substring in SQL
        self.fetchval_queue: list = []
        self.executes: list[tuple[str, tuple]] = []
        self.sql_log: list[tuple[str, tuple]] = []

    async def fetchrow(self, sql: str, *args) -> dict | None:
        self.sql_log.append((sql, args))
        # Route-specific overrides — match by SQL substring.
        for marker, rows in self.fetchrow_overrides.items():
            if marker in sql:
                return rows.pop(0) if rows else None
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
        self.sql_log.append((sql, args))
        return []

    def transaction(self):
        """compare.py wraps the run INSERT and
        free-tier attempt write in conn.transaction(). The shape test
        just needs the context-manager protocol — asyncpg's real impl
        opens a SAVEPOINT/tx but for fakes a no-op is fine."""

        class _Tx:
            async def __aenter__(self_inner):
                return self_inner

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return _Tx()


def _use_scripted(db_pool, conn: _ScriptedConn) -> None:
    db_pool.conn = conn


class TestFreeTierGateIntegration:
    """Plan 32-11 — POST /api/compare/runs behind enforce_free_tier_entry."""

    def test_mx_fail_returns_400_no_insert(self, client, db_pool, mocker):
        """D-29: email MX check fail → 400, zero comparison_runs INSERTs."""
        def _mx_fail(email):
            return False, 'The domain name bogus-xyz.com does not exist.'

        mocker.patch(
            'api.services.free_tier_gate.validate_email_with_mx',
            new=_mx_fail,
        )
        mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')

        parse_row = _make_parse_row()
        conn = _ScriptedConn()
        conn.fetchrow_queue = [None, parse_row]
        conn.fetchval_queue = [0]
        _use_scripted(db_pool, conn)

        resp = client.post(
            '/api/compare/runs',
            json={
                'home_dispensary_id': 'disp_abc',
                'parse_id': parse_row['id'],
                'email': 'op@bogus-xyz.com',
            },
            headers=auth_headers(),
        )
        assert resp.status_code == 400, resp.text
        detail = resp.json()['detail']
        assert detail['error']['code'] == 'email_invalid'
        assert 'bogus-xyz.com' in detail['error']['message']
        assert not any('INSERT INTO comparison_runs' in sql for sql, _ in conn.executes)

    def test_30day_gate_returns_429_no_insert(self, client, db_pool, mocker):
        """D-29: prior free attempt inside 30d → 429, zero comparison_runs INSERTs."""
        def _mx_ok(email):
            return True, email.lower()

        mocker.patch(
            'api.services.free_tier_gate.validate_email_with_mx',
            new=_mx_ok,
        )
        mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')

        parse_row = _make_parse_row()
        conn = _ScriptedConn()
        # Order of fetchrow calls: swap guard, parse lookup, 30-day gate.
        # Use SQL-marker overrides so the gate-lookup fires a truthy row
        # regardless of earlier queue state.
        conn.fetchrow_overrides = {
            'FROM free_tier_attempts': [{'?column?': 1}],
        }
        conn.fetchrow_queue = [None, parse_row]
        conn.fetchval_queue = [0]  # free tier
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
        assert resp.status_code == 429, resp.text
        detail = resp.json()['detail']
        assert detail['error']['code'] == 'free_tier_exhausted'
        assert '30 days' in detail['error']['message']
        # The 30-day SELECT fired, but no INSERT into comparison_runs.
        assert not any('INSERT INTO comparison_runs' in sql for sql, _ in conn.executes)

    def test_free_teaser_happy_path_creates_run_and_records_attempt(
        self, client, db_pool, mocker,
    ):
        """All gates pass → 200 + comparison_runs + free_tier_attempts row."""
        def _mx_ok(email):
            return True, email.lower()

        mocker.patch(
            'api.services.free_tier_gate.validate_email_with_mx',
            new=_mx_ok,
        )
        defer_mock = mocker.AsyncMock(return_value=None)
        mocker.patch(
            'api.services.queue.tasks.run_comparison.defer_async',
            new=defer_mock,
        )
        mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')

        parse_row = _make_parse_row()
        conn = _ScriptedConn()
        # 30-day gate SELECT returns None → allowed.
        conn.fetchrow_overrides = {'FROM free_tier_attempts': [None]}
        conn.fetchrow_queue = [None, parse_row]
        conn.fetchval_queue = [0]  # free tier
        _use_scripted(db_pool, conn)

        resp = client.post(
            '/api/compare/runs',
            json={
                'home_dispensary_id': 'disp_abc',
                'parse_id': parse_row['id'],
                'email': 'Op@Example.com',
            },
            headers=auth_headers(),
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body['status'] == 'paid'
        assert body['checkout_url'] is None
        # Exactly one INSERT into comparison_runs + one INSERT into free_tier_attempts.
        comparison_inserts = [
            sql for sql, _ in conn.executes if 'INSERT INTO comparison_runs' in sql
        ]
        attempt_inserts = [
            sql for sql, _ in conn.executes if 'free_tier_attempts' in sql
        ]
        assert len(comparison_inserts) == 1
        assert len(attempt_inserts) == 1
        # Procrastinate task deferred with the new run_id.
        assert defer_mock.await_count == 1

    def test_repeat_run_still_runs_gate_and_enqueues(self, client, db_pool, mocker):
        """Market Scan is free (2026-06-17): there is no paid branch, so the
        free-tier gate fires for EVERY non-admin run - including a repeat run
        that would formerly have skipped the gate and routed to Stripe. The run
        enqueues immediately and returns status='paid'."""
        gate_mock = mocker.AsyncMock(return_value=('op@example.com', None))
        mocker.patch('api.routers.compare.enforce_free_tier_entry', new=gate_mock)
        mocker.patch('api.routers.compare.record_free_tier_attempt', new=mocker.AsyncMock())
        mocker.patch('api.routers.compare._rubric_version_str', return_value='stub:test')
        defer_mock = mocker.AsyncMock(return_value=None)
        mocker.patch(
            'api.services.queue.tasks.run_comparison.defer_async',
            new=defer_mock,
        )

        parse_row = _make_parse_row()
        conn = _ScriptedConn()
        conn.fetchrow_queue = [None, parse_row]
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
        # The gate fired and the task was enqueued.
        assert gate_mock.await_count == 1
        assert defer_mock.await_count == 1
