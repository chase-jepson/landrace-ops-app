"""Phase 28 Plan 03 fixtures.

Strategy: most route tests should NOT talk to a live Supabase. Instead, we
stub the asyncpg pool with a minimal in-memory fake that records the SQL it
would run and returns canned rows. Tests that need live DB must be marked
with `@pytest.mark.integration` (excluded by default in CI).
"""
from __future__ import annotations

import os
from typing import Any
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient


# Default env for tests so api.db doesn't blow up on import.
os.environ.setdefault(
    'SUPABASE_POOLER_URL',
    'postgresql://test:test@localhost:6543/test',
)
os.environ.setdefault(
    'API_CORS_ALLOW_ORIGINS',
    'https://landraceops.com,https://www.landraceops.com',
)
# Phase 36 P5.3 (api/01 H-3) — rubric_version() now requires GIT_SHA in
# any code path that doesn't pass git_sha= explicitly. Tests that call
# the compare router transitively hit _rubric_version_str() which has
# no override, so set a sentinel here.
os.environ.setdefault('GIT_SHA', 'test-sha')
# Issue #10 — disable slowapi in tests. Without this, the 30/min default
# limit fires on the 31st request in a single test session (fixtures
# share a TestClient that reuses the same fake "client.host"), causing
# spurious 429s in tests that exercise many compare endpoints in a row.
os.environ.setdefault('SLOWAPI_ENABLED', '0')


class FakeConnection:
    """Minimal asyncpg.Connection stand-in.

    `fetch_rows` and `fetchval_value` are set by per-test fixtures so routes
    see exactly the rows they expect. `last_sql` / `last_args` are recorded
    so tests can assert on the query shape.
    """

    def __init__(self) -> None:
        self.fetch_rows: list[dict[str, Any]] = []
        # Rows returned by enrichment queries against join tables (product
        # attributes, cannabinoids, etc). Tests that care about nested
        # payloads set this; default [] yields empty nested lists.
        self.join_rows: list[dict[str, Any]] = []
        # Task 5.3 (trivia teams broadcast) needs a multi-row fetch that
        # does NOT share the fetchrow sequence in fetch_rows. When set to
        # a non-None list, ``fetch()`` returns this instead of fetch_rows
        # for queries that don't match the join-table heuristic.
        self.fetchall_rows: list[dict[str, Any]] | None = None
        self.fetchval_value: Any = 1
        # `last_sql` is the FIRST (primary) SQL executed in a request, not
        # the last. Enrichment queries that follow run afterwards but tests
        # usually care about the main query shape.
        self.last_sql: str | None = None
        self.last_args: tuple = ()
        self.sql_log: list[tuple[str, tuple]] = []
        # List of rows for cursor() streaming (CSV export path)
        self.cursor_rows: list[dict[str, Any]] = []
        # Task 4.2 (trivia join) needs sequential rows for two fetchrow calls
        # in a single handler. _fetchrow_calls counts calls; when fetch_rows
        # has multiple entries, we dispense in order (capped at the last
        # entry for backward compat with single-row stagings).
        self._fetchrow_calls: int = 0

    def reset_log(self) -> None:
        """Clear recorded SQL so the next request's first query becomes
        ``last_sql``. Call this between requests in multi-request tests."""
        self.last_sql = None
        self.last_args = ()
        self.sql_log = []

    async def fetch(self, sql: str, *args: Any) -> list[dict[str, Any]]:
        self.sql_log.append((sql, args))
        if self.last_sql is None:
            # First fetch in a request — this is the primary query tests
            # care about. Subsequent enrichment queries don't clobber it.
            self.last_sql = sql
            self.last_args = args
        lowered = sql.lower()
        # Enrichment queries against join tables default to []. Tests that
        # want nested payloads set `join_rows`.
        if any(
            marker in lowered
            for marker in (
                'product_attribute_joins',
                'product_cannabinoid_joins',
                'product_concentrate_type_joins',
                'strain_terpene_joins',
                'strain_attribute_joins',
                'dispensary_hours',
            )
        ):
            return list(self.join_rows)
        # Task 5.3: when a handler mixes fetchrow (sequential single-row
        # results) and fetch (multi-row) in one request, fall back to a
        # separate ``fetchall_rows`` source so the multi-row query doesn't
        # accidentally drain the fetchrow sequence.
        if self.fetchall_rows is not None:
            return list(self.fetchall_rows)
        return list(self.fetch_rows)

    async def fetchval(self, sql: str, *args: Any) -> Any:
        self.last_sql = sql
        self.last_args = args
        return self.fetchval_value

    async def fetchrow(self, sql: str, *args: Any) -> dict[str, Any] | None:
        """Plan 32-07 compare routes use fetchrow for single-row lookups.

        Returns rows from `fetch_rows`: if the list has one entry, returns
        it every call (back-compat with single-row stagings used by most
        tests). If multiple entries are staged (e.g. trivia join's two-step
        lookup+insert flow), dispenses them in order and clamps to the last
        entry after exhaustion. Returns None when `fetch_rows` is empty.
        """
        self.sql_log.append((sql, args))
        if self.last_sql is None:
            self.last_sql = sql
            self.last_args = args
        if not self.fetch_rows:
            return None
        idx = min(self._fetchrow_calls, len(self.fetch_rows) - 1)
        self._fetchrow_calls += 1
        return self.fetch_rows[idx]

    async def execute(self, sql: str, *args: Any) -> str:
        """Plan 32-07 routes INSERT into csv_parses + comparison_runs.

        FakeConnection doesn't persist anything — just records the SQL so
        tests can assert on shape. Returns the standard asyncpg status tag.
        """
        self.sql_log.append((sql, args))
        if self.last_sql is None:
            self.last_sql = sql
            self.last_args = args
        return 'INSERT 0 1'

    def cursor(self, sql: str, *args: Any, **_kwargs: Any):
        self.sql_log.append((sql, args))
        if self.last_sql is None:
            self.last_sql = sql
            self.last_args = args
        rows = self.cursor_rows

        class _Cursor:
            def __aiter__(self_inner):
                async def gen():
                    for r in rows:
                        yield r
                return gen()

        return _Cursor()

    def transaction(self):
        """No-op async context manager so cursor() callers can wrap in
        `async with conn.transaction()`. asyncpg's real implementation
        opens a SAVEPOINT-or-tx, but for shape tests we just need the
        context-manager protocol to compile."""

        class _Tx:
            async def __aenter__(self_inner):
                return self_inner

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return _Tx()


class FakePool:
    def __init__(self) -> None:
        self.conn = FakeConnection()

    def acquire(self):
        conn = self.conn

        class _Ctx:
            async def __aenter__(self_inner):
                return conn

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return _Ctx()

    async def close(self) -> None:
        pass


@pytest.fixture
def fake_pool() -> FakePool:
    return FakePool()


@pytest.fixture
def app(fake_pool, monkeypatch):
    # Prevent real pool init on startup/shutdown
    from api import db as api_db

    async def _fake_init_pool():
        api_db._pool = fake_pool  # type: ignore[assignment]
        return fake_pool

    monkeypatch.setattr(api_db, 'init_pool', _fake_init_pool)
    # Override get_pool so Depends(get_pool) returns our fake
    api_db._pool = fake_pool  # type: ignore[assignment]

    from api.main import app as fastapi_app

    # In case app was already imported and holds a stale reference, override
    # the dependency explicitly.
    fastapi_app.dependency_overrides[api_db.get_pool] = lambda: fake_pool
    yield fastapi_app
    fastapi_app.dependency_overrides.clear()


@pytest.fixture
def client(app):
    return TestClient(app)


@pytest.fixture
def db_pool(fake_pool) -> FakePool:
    """Alias for route tests that want to poke the fake connection directly."""
    return fake_pool


@pytest.fixture
def admin_user():
    """A canonical AdminUser principal for happy-path tests."""
    from api.auth import AdminUser

    return AdminUser(
        id='00000000-0000-0000-0000-000000000001',
        email='admin@example.com',
    )


@pytest.fixture
def admin_client(client, db_pool, admin_user):
    """TestClient with require_admin overridden to return ``admin_user``.

    Yields a ``(client, db_pool)`` tuple so route shape tests can poke the
    fake connection (set fetch_rows / fetchval_value) without re-deriving
    the FakePool.
    """
    from api.main import app
    from api.auth import require_admin

    async def _fake_admin():
        return admin_user

    app.dependency_overrides[require_admin] = _fake_admin
    try:
        yield client, db_pool
    finally:
        app.dependency_overrides.pop(require_admin, None)


@pytest.fixture(autouse=True)
def _example_banners(monkeypatch):
    """Register invented store banners, so tests need no real store names."""
    from api.services.scoring import positioning

    for banner in ('Example Banner', 'Examplevape', 'Sample Banner'):
        monkeypatch.setitem(
            positioning._BRAND_HOUSE_REGISTRY, banner, (banner.lower(),),
        )
