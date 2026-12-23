"""Tests for api.services.free_tier_gate (Plan 32-11 Task 2).

Covers:
  - can_run_free_teaser: 30-day scope, case-insensitive email, per-home isolation
  - record_free_tier_attempt: ON CONFLICT DO NOTHING idempotency, optional run_id
  - enforce_free_tier_entry: composite gate order + HTTPException shapes
    (400 email_invalid, 429 free_tier_exhausted).
"""
from __future__ import annotations

from typing import Any

import pytest
from fastapi import HTTPException


import os
from api.services import free_tier_gate


# ---------------------------------------------------------------------------
# FakeConnection — minimal asyncpg stand-in for the gate service tests.
# ---------------------------------------------------------------------------


class FakeConnection:
    """Records SQL + optionally returns canned fetchrow responses."""

    def __init__(self) -> None:
        self.fetchrow_return: dict[str, Any] | None = None
        self.executes: list[tuple[str, tuple]] = []
        self.fetchrows: list[tuple[str, tuple]] = []

    async def fetchrow(self, sql: str, *args) -> dict[str, Any] | None:
        self.fetchrows.append((sql, args))
        return self.fetchrow_return

    async def execute(self, sql: str, *args) -> str:
        self.executes.append((sql, args))
        return 'INSERT 0 1'


# ---------------------------------------------------------------------------
# can_run_free_teaser
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_can_run_true_when_no_prior_attempt():
    conn = FakeConnection()
    conn.fetchrow_return = None
    ok = await free_tier_gate.can_run_free_teaser(conn, 'user@example.com', 'home_A')
    assert ok is True


@pytest.mark.asyncio
async def test_can_run_false_when_prior_attempt_inside_30d():
    conn = FakeConnection()
    conn.fetchrow_return = {'?column?': 1}
    ok = await free_tier_gate.can_run_free_teaser(conn, 'user@example.com', 'home_A')
    assert ok is False


@pytest.mark.asyncio
async def test_can_run_uses_30_day_window_and_lower_email():
    conn = FakeConnection()
    conn.fetchrow_return = None
    await free_tier_gate.can_run_free_teaser(conn, 'User@Example.com', 'home_A')
    assert len(conn.fetchrows) == 1
    sql, args = conn.fetchrows[0]
    # The query must filter to the 30-day window and lowercase the email.
    assert '30 days' in sql
    assert 'LOWER($1)' in sql
    # Args pass the raw email — LOWER runs in SQL so DB is the source of truth.
    assert args[0] == 'User@Example.com'
    assert args[1] == 'home_A'


@pytest.mark.asyncio
async def test_can_run_scoped_by_home_dispensary():
    """Different home_dispensary_id → same email gets a fresh allow.

    The service just forwards both params; this is really a spec check — the
    gate is per (email, home), not global per email.
    """
    conn = FakeConnection()
    conn.fetchrow_return = None  # no match for this (email, home)
    ok = await free_tier_gate.can_run_free_teaser(conn, 'shared@example.com', 'home_B')
    assert ok is True
    # home_B appears in the args, so SQL parameter binding will scope the check.
    _, args = conn.fetchrows[0]
    assert args[1] == 'home_B'


# ---------------------------------------------------------------------------
# record_free_tier_attempt
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_record_attempt_uses_on_conflict_do_nothing():
    conn = FakeConnection()
    await free_tier_gate.record_free_tier_attempt(conn, 'user@example.com', 'home_A')
    assert len(conn.executes) == 1
    sql, _ = conn.executes[0]
    assert 'INSERT INTO free_tier_attempts' in sql
    assert 'ON CONFLICT' in sql
    assert 'DO NOTHING' in sql


@pytest.mark.asyncio
async def test_record_attempt_is_idempotent():
    conn = FakeConnection()
    await free_tier_gate.record_free_tier_attempt(conn, 'user@example.com', 'home_A')
    # The FakeConnection.execute never raises regardless of duplicate key —
    # this mirrors ON CONFLICT DO NOTHING behavior at the DB level.
    await free_tier_gate.record_free_tier_attempt(conn, 'user@example.com', 'home_A')
    assert len(conn.executes) == 2


@pytest.mark.asyncio
async def test_record_attempt_writes_run_id_when_passed():
    conn = FakeConnection()
    run_uuid = '11111111-1111-1111-1111-111111111111'
    await free_tier_gate.record_free_tier_attempt(
        conn, 'user@example.com', 'home_A', run_id=run_uuid,
    )
    _, args = conn.executes[0]
    assert run_uuid in args


@pytest.mark.asyncio
async def test_record_attempt_run_id_defaults_to_none():
    conn = FakeConnection()
    await free_tier_gate.record_free_tier_attempt(conn, 'user@example.com', 'home_A')
    _, args = conn.executes[0]
    assert args[-1] is None  # run_id parameter is last


# ---------------------------------------------------------------------------
# enforce_free_tier_entry — composite gate
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_enforce_email_mx_fail_raises_400(monkeypatch):
    def _invalid(email):
        return False, 'The domain name bogus-xyz.com does not exist.'

    monkeypatch.setattr(free_tier_gate, 'validate_email_with_mx', _invalid)
    conn = FakeConnection()

    with pytest.raises(HTTPException) as excinfo:
        await free_tier_gate.enforce_free_tier_entry(
            conn, 'user@bogus-xyz.com', 'home_A', None,
        )
    assert excinfo.value.status_code == 400
    assert excinfo.value.detail['error']['code'] == 'email_invalid'
    assert 'bogus-xyz.com' in excinfo.value.detail['error']['message']


@pytest.mark.asyncio
async def test_enforce_30day_gate_fail_raises_429(monkeypatch):
    def _mx_ok(email):
        return True, email.lower()

    monkeypatch.setattr(free_tier_gate, 'validate_email_with_mx', _mx_ok)

    conn = FakeConnection()
    conn.fetchrow_return = {'?column?': 1}  # prior attempt exists

    with pytest.raises(HTTPException) as excinfo:
        await free_tier_gate.enforce_free_tier_entry(
            conn, 'user@example.com', 'home_A', None,
        )
    assert excinfo.value.status_code == 429
    assert excinfo.value.detail['error']['code'] == 'free_tier_exhausted'
    assert '30 days' in excinfo.value.detail['error']['message']


@pytest.mark.asyncio
async def test_enforce_happy_path_returns_normalized_email_and_does_not_record(monkeypatch):
    def _mx_ok(email):
        return True, 'user@example.com'

    monkeypatch.setattr(free_tier_gate, 'validate_email_with_mx', _mx_ok)

    conn = FakeConnection()
    conn.fetchrow_return = None  # no prior attempt

    normalized, ip_hash = await free_tier_gate.enforce_free_tier_entry(
        conn, 'User@Example.com', 'home_A', '1.2.3.4',
    )
    assert normalized == 'user@example.com'
    # ip_hash is None unless IP_HASH_PEPPER is set — defaults this way in tests.
    assert ip_hash is None
    # enforce_free_tier_entry does NOT write; caller records AFTER the
    # comparison_runs INSERT succeeds so a failed insert leaves no bookkeeping
    # orphan.
    assert conn.executes == []


# ---------------------------------------------------------------------------
# Phase 35 F-12 — IP-hash daily cap
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_enforce_ip_cap_trips_429(monkeypatch):
    """When IP_HASH_PEPPER is set and N attempts already exist for the
    hashed IP today, the gate returns 429 free_tier_ip_cap."""

    def _mx_ok(email):
        return True, 'fresh@example.com'

    monkeypatch.setenv('IP_HASH_PEPPER', 'unit-test-pepper')
    monkeypatch.setattr(free_tier_gate, 'validate_email_with_mx', _mx_ok)

    # FakeConnection returns the canned fetchrow value for can_run_free_teaser
    # AND fetchval for ip_attempt_count_today; the latter is the cap-check
    # path. Patch ip_attempt_count_today directly to keep the test focused.
    conn = FakeConnection()
    conn.fetchrow_return = None  # 30-day gate clear

    async def _over_cap(_conn, _ip_hash):
        return free_tier_gate._MAX_FREE_RUNS_PER_IP_PER_DAY

    monkeypatch.setattr(
        free_tier_gate, 'ip_attempt_count_today', _over_cap,
    )

    with pytest.raises(HTTPException) as excinfo:
        await free_tier_gate.enforce_free_tier_entry(
            conn, 'fresh@example.com', 'home_A', '8.8.8.8',
        )
    assert excinfo.value.status_code == 429
    assert excinfo.value.detail['error']['code'] == 'free_tier_ip_cap'


@pytest.mark.asyncio
async def test_enforce_ip_cap_skipped_without_pepper(monkeypatch):
    """When IP_HASH_PEPPER is unset, ip_hash is None and the IP gate is bypassed."""

    def _mx_ok(email):
        return True, 'fresh@example.com'

    monkeypatch.delenv('IP_HASH_PEPPER', raising=False)
    monkeypatch.setattr(free_tier_gate, 'validate_email_with_mx', _mx_ok)

    conn = FakeConnection()
    conn.fetchrow_return = None

    normalized, ip_hash = await free_tier_gate.enforce_free_tier_entry(
        conn, 'fresh@example.com', 'home_A', '8.8.8.8',
    )
    assert normalized == 'fresh@example.com'
    assert ip_hash is None
