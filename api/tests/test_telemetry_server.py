"""Phase 33-10 Task 3 — emit_event_server unit tests.

Uses a fake asyncpg pool that records the SQL it would execute so tests
assert query shape + params. Live-DB integration coverage lives in
api/tests/test_admin_telemetry_integration.py (skipped without TEST_DATABASE_URL).
"""
from __future__ import annotations

from typing import Any
from uuid import UUID, uuid4

import pytest

from api.telemetry import emit_event_server


pytestmark = pytest.mark.asyncio


class _RecordingConn:
    def __init__(self, *, raise_on_execute: Exception | None = None) -> None:
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self.raise_on_execute = raise_on_execute

    async def execute(self, sql: str, *args: Any) -> str:
        self.calls.append((sql, args))
        if self.raise_on_execute is not None:
            raise self.raise_on_execute
        return "INSERT 0 1"


class _RecordingPool:
    def __init__(self, *, raise_on_execute: Exception | None = None) -> None:
        self.conn = _RecordingConn(raise_on_execute=raise_on_execute)

    def acquire(self):
        conn = self.conn

        class _Ctx:
            async def __aenter__(self_inner):
                return conn

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return _Ctx()


async def test_emit_inserts_event_row():
    pool = _RecordingPool()
    sid = uuid4()
    uid = uuid4()
    await emit_event_server(
        pool,  # type: ignore[arg-type]
        "run_started",
        session_id=sid,
        surface="compare",
        user_id=uid,
        properties={"run_id": "r-1"},
    )
    assert len(pool.conn.calls) == 1
    sql, args = pool.conn.calls[0]
    assert "INSERT INTO public.events" in sql
    assert args[0] == "run_started"
    assert args[1] == "compare"
    assert args[2] == str(uid)
    assert args[3] == str(sid)
    # properties is jsonb-encoded so it lands as a JSON string here.
    assert '"run_id"' in args[4]


async def test_emit_skips_when_session_id_missing():
    pool = _RecordingPool()
    await emit_event_server(
        pool,  # type: ignore[arg-type]
        "login",
        session_id=None,
    )
    assert pool.conn.calls == []


async def test_emit_rejects_unknown_surface():
    pool = _RecordingPool()
    with pytest.raises(ValueError, match="surface="):
        await emit_event_server(
            pool,  # type: ignore[arg-type]
            "login",
            session_id=uuid4(),
            surface="not_a_surface",
        )
    assert pool.conn.calls == []


async def test_emit_swallows_db_errors():
    """Best-effort: emit_event_server must NEVER cascade DB errors to caller."""
    pool = _RecordingPool(raise_on_execute=RuntimeError("boom"))
    # Should not raise.
    await emit_event_server(
        pool,  # type: ignore[arg-type]
        "login",
        session_id=uuid4(),
        surface="web-next",
    )
    # Call attempt was recorded before raising; that's fine.
    assert len(pool.conn.calls) == 1


async def test_emit_handles_string_session_id():
    """Real callers may pass either UUID or str; both must work."""
    pool = _RecordingPool()
    sid_str = str(uuid4())
    await emit_event_server(
        pool,  # type: ignore[arg-type]
        "login",
        session_id=sid_str,
        surface="web-next",
    )
    assert pool.conn.calls[0][1][3] == sid_str
