"""Issue #46: replace cohort competitors with <50 products until we have 10 viable.

Behavior:
  - Executor pulls up to MAX_CANDIDATES (25) from select_nearest.
  - Iterates in distance order. A menu counts as "viable" iff
    `len(menu.products) >= MIN_VIABLE_PRODUCTS` (50).
  - Anything else (None, error, no_menu, or
    a thin <50-product menu) is recorded with the appropriate menu_status
    but does NOT count toward the 10-viable target.
  - Stops once 10 viable menus accrue, OR once the candidate list runs out.
  - The leaderboard still ships in distance order — among the 10 viable rows.
"""
from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from api.services.scoring.types import NormalizedMenu, NormalizedProduct
from api.tests.test_pipeline.test_executor_happy import (
    _competitor_row,
    _engine_result,
    _run_row,
    comp_id_from,
)


def _menu(comp_id: str, *, n_products: int) -> NormalizedMenu:
    return NormalizedMenu(
        dispensary_id=comp_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(
            NormalizedProduct(
                id=f'{comp_id}-p{i}', name=f'Prod {i}', brand='X',
                category='flower', size='3.5g', price_cents=3000,
                thc_pct=20.0, description='ok', image_url=None, in_stock=True,
            )
            for i in range(n_products)
        ),
    )


@pytest.mark.asyncio
async def test_thin_competitors_replaced_until_ten_viable(fake_pool, monkeypatch):
    """5 of the first 10 closest return <50 products; executor walks the
    next 5 nearest to fill the cohort. Total reads = 15. Final cohort
    has 10 viable rows."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]
    competitors = [_competitor_row(i) for i in range(20)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    # First 10 nearest: 5 are thin (<50), 5 are healthy.
    # Next 10 (rank 10..19): all healthy.
    thin_ids = {f'comp-{i}' for i in (0, 2, 4, 6, 8)}
    reads: list[str] = []

    def _read(menu_url):
        comp_id = comp_id_from(menu_url)
        reads.append(comp_id)
        n = 10 if comp_id in thin_ids else 80
        return _menu(comp_id, n_products=n)

    monkeypatch.setattr(executor, 'read_local_menu', _read)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result(80.0)))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # We read 15 — first 10 + 5 replacements.
    assert len(reads) == 15

    # Per-row upserts: 5 'thin', 10 'ok'.
    upserts = [
        e for e in fake_pool.conn.sql_log
        if 'INSERT INTO comparison_run_competitors' in e[0]
    ]
    thin_count = sum(1 for e in upserts if 'thin_menu' in e[1])
    ok_count = sum(1 for e in upserts if "'ok'" in e[0] or 'ok' == _status_of(e))
    assert thin_count == 5, f'expected 5 thin_menu rows, got {thin_count}'
    # 10 ok rows landed (the 10 that won viability).
    ok_rows = [e for e in upserts if _status_of(e) == 'ok']
    assert len(ok_rows) == 10


@pytest.mark.asyncio
async def test_walks_up_to_max_candidates_when_market_is_thin(fake_pool, monkeypatch):
    """A market where ~70% of dispensaries return thin menus. Executor
    walks up to 25 candidates and ships with whatever viable rows it
    found (no failure, no extra reads beyond the cap)."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]
    competitors = [_competitor_row(i) for i in range(30)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    # Pattern: every 3rd is healthy. Out of 25 candidates, 8-9 will be viable.
    reads: list[str] = []

    def _read(menu_url):
        comp_id = comp_id_from(menu_url)
        reads.append(comp_id)
        idx = int(comp_id.split('-')[1])
        n = 80 if idx % 3 == 0 else 5
        return _menu(comp_id, n_products=n)

    monkeypatch.setattr(executor, 'read_local_menu', _read)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result(40.0)))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # Capped at 25 even though we never hit 10 viable.
    assert len(reads) == 25
    # Run still completes — no failure path.
    statuses = [
        a[0] for sql, a in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql
        and 'SET status = $1' in sql
        and a
    ]
    assert 'completed' in statuses or any(
        "'completed'" in sql for sql, _ in fake_pool.conn.sql_log
    )


@pytest.mark.asyncio
async def test_first_ten_all_healthy_no_replacement(fake_pool, monkeypatch):
    """The happy path: first 10 all healthy → executor stops at 10 reads.
    No extra candidate work, no thin-row upserts."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]
    competitors = [_competitor_row(i) for i in range(20)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    reads: list[str] = []

    def _read(menu_url):
        comp_id = comp_id_from(menu_url)
        reads.append(comp_id)
        return _menu(comp_id, n_products=100)

    monkeypatch.setattr(executor, 'read_local_menu', _read)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result(85.0)))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    assert len(reads) == 10  # exact stop at 10 viable
    upserts = [
        e for e in fake_pool.conn.sql_log
        if 'INSERT INTO comparison_run_competitors' in e[0]
    ]
    assert len(upserts) == 10
    assert not any('thin_menu' in e[1] for e in upserts)


@pytest.mark.asyncio
async def test_errors_and_no_menu_also_get_replaced(fake_pool, monkeypatch):
    """Mixed cohort: rank 0 errors, rank 1 has no_menu, ranks 2-9
    are thin, ranks 10-19 are healthy. Executor must walk past all the
    failures and thin rows to land 10 viable."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]

    competitors = []
    # Rank 0: menu error.
    competitors.append(_competitor_row(0))
    # Rank 1: no menu on file.
    competitors.append(_competitor_row(1, has_menu=False))
    # Ranks 2-9: thin.
    for i in range(2, 10):
        competitors.append(_competitor_row(i))
    # Ranks 10-19: healthy.
    for i in range(10, 20):
        competitors.append(_competitor_row(i))

    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    reads: list[str] = []

    def _read(menu_url):
        comp_id = comp_id_from(menu_url)
        reads.append(comp_id)
        if comp_id == 'comp-0':
            raise RuntimeError('boom')
        idx = int(comp_id.split('-')[1])
        # ranks 2-9 thin, 10+ healthy.
        n = 80 if idx >= 10 else 5
        return _menu(comp_id, n_products=n)

    monkeypatch.setattr(executor, 'read_local_menu', _read)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result(60.0)))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # Read: 0 (err), 2-9 (8 thin), 10-19 (10 healthy) = 19. Rank 1
    # short-circuits with no_menu and is NOT read.
    assert 'comp-1' not in reads
    assert len(reads) == 19

    upserts = [
        e for e in fake_pool.conn.sql_log
        if 'INSERT INTO comparison_run_competitors' in e[0]
    ]
    assert sum(1 for e in upserts if 'no_menu' in e[1]) == 1
    assert sum(1 for e in upserts if "'error'" in e[0] or _status_of(e) == 'error') == 1
    assert sum(1 for e in upserts if 'thin_menu' in e[1]) == 8
    assert sum(1 for e in upserts if _status_of(e) == 'ok') == 10


def _status_of(entry: tuple) -> str | None:
    """Pull `menu_status` arg out of a comparison_run_competitors INSERT."""
    sql, args = entry
    if 'INSERT INTO comparison_run_competitors' not in sql:
        return None
    # In _upsert_competitor_row the status is the 5th positional arg ($5).
    if len(args) >= 5:
        return args[4]
    return None
