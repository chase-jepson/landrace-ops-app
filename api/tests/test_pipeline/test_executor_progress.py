"""Progress + teaser + per-competitor-failure tests for run_pipeline."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from api.services.scoring.types import NormalizedMenu, NormalizedProduct
from api.tests.test_pipeline.test_executor_happy import (
    _competitor_row,
    _engine_result,
    _home_menu,
    _run_row,
    _viable_products,
    comp_id_from,
)


@pytest.mark.asyncio
async def test_per_competitor_failure_logged_run_still_completes(fake_pool, monkeypatch):
    '''Test 4: 14 of 15 succeed, 1 raises. Failing competitor's row is
    upserted with menu_status='error' + last_error set. Run still
    reaches 'completed'.'''
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]

    competitors = [_competitor_row(i) for i in range(15)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    fail_id = competitors[7].id

    def _fake_read(menu_url):
        comp_id = comp_id_from(menu_url)
        if comp_id == fail_id:
            raise RuntimeError('single-menu-error-xyz')
        return NormalizedMenu(
            dispensary_id=comp_id, source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _fake_read)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result()))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # The failing competitor row has last_error set.
    comp_upserts = [
        e for e in fake_pool.conn.sql_log
        if 'INSERT INTO comparison_run_competitors' in e[0]
    ]
    # Issue #46: executor walks past the 1 failure to land 10 viable, so
    # 11 upserts total (10 ok + 1 error).
    assert len(comp_upserts) == 11
    # Check the failing one.
    err_upserts = [
        e for e in comp_upserts
        if e[1][0] == 'run-uuid-1' and e[1][1] == fail_id
    ]
    assert len(err_upserts) == 1
    # Args shape: (run_id, dispensary_id, rank, status, adapter, last_error)
    # where status is 'error' and last_error contains the message.
    args = err_upserts[0][1]
    # Find 'error' and the error message among the args.
    assert 'error' in args
    err_msg = next((a for a in args if isinstance(a, str) and 'single-menu-error-xyz' in a), None)
    assert err_msg is not None

    # Run reached 'completed'.
    completed_updates = [
        e for e in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in e[0] and "'completed'" in e[0]
    ]
    assert len(completed_updates) >= 1


@pytest.mark.asyncio
async def test_progress_writes_per_competitor(fake_pool, monkeypatch):
    '''Test 5: after every competitor menu is read, UPDATE on
    competitors_read is issued. Also, total_competitors is UPDATEd once
    after select_nearest.

    Schema note: the applied Phase 32-01 schema uses `competitors_read`
    + `competitors_total` (no `competitors_completed` / `total_competitors`).
    '''
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]

    competitors = [_competitor_row(i) for i in range(20)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    def _fake_read(menu_url):
        comp_id = comp_id_from(menu_url)
        return NormalizedMenu(
            dispensary_id=comp_id, source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _fake_read)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result()))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # Issue #46: total_competitors is the TARGET cohort size (10), not the
    # candidate pool. competitors_read counts viable rows (1..10).
    total_updates = [
        e for e in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in e[0] and 'competitors_total' in e[0]
    ]
    assert len(total_updates) >= 1
    assert any(10 in t[1] for t in total_updates)

    progress_updates = [
        e for e in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in e[0] and 'competitors_read' in e[0]
    ]
    counter_values = [a[1][0] for a in progress_updates if isinstance(a[1][0], int)]
    assert 1 in counter_values and 10 in counter_values
    assert len(progress_updates) >= 10


@pytest.mark.asyncio
async def test_teaser_json_written_to_full_report(fake_pool, monkeypatch):
    '''Test 6: after scoring, full_report_json contains a teaser key with
    {overall_score, top_3_competitor_names, locked_dim_count: 8}.

    Schema note: the applied schema uses a single `full_report_json jsonb`
    column (teaser lives under a "teaser" key). There is no separate
    `teaser_json` column.'''
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]

    competitors = [_competitor_row(i) for i in range(12)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    def _fake_read(menu_url):
        comp_id = comp_id_from(menu_url)
        return NormalizedMenu(
            dispensary_id=comp_id, source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _fake_read)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result(78.3)))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # Find the persist UPDATE (writes full_report_json).
    persist_updates = [
        e for e in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in e[0] and 'full_report_json' in e[0]
    ]
    assert len(persist_updates) >= 1
    # Extract the json blob from args.
    sql, args = persist_updates[-1]
    json_arg = next((a for a in args if isinstance(a, str) and '"teaser"' in a), None)
    assert json_arg is not None
    parsed = json.loads(json_arg)
    teaser = parsed['teaser']
    assert teaser['locked_dim_count'] == 8
    assert teaser['overall_score'] == 78.3
    assert isinstance(teaser['top_3_competitor_names'], list)
    assert len(teaser['top_3_competitor_names']) == 3


@pytest.mark.asyncio
async def test_leaderboard_rows_carry_score_based_rank(fake_pool, monkeypatch):
    """PR 5.12 (#284): every leaderboard row carries a `rank` field that
    matches the canonical score-based rank scheme used by the cover and
    exec summary.

    Without this, the FE LeaderboardTable falls back to positional index
    in the distance-ordered array, which surfaces low-scoring near
    neighbors at rank #2 - contradicting the cover's score-based
    'rank #6 of 10'.
    """
    from api.services.pipeline import executor
    from api.services.scoring.types import CompetitorScore

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]

    # Three competitors in distance order. comp-0 is closest, comp-2 is
    # farthest. Give them descending scores so distance order and score
    # order disagree: comp-0 should rank #3, comp-1 #2, comp-2 #1.
    competitors = [_competitor_row(i) for i in range(3)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    def _fake_read(menu_url):
        comp_id = comp_id_from(menu_url)
        return NormalizedMenu(
            dispensary_id=comp_id, source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _fake_read)
    custom_engine_result = _engine_result(
        78.3, competitor_slugs=('comp-0', 'comp-1', 'comp-2'),
    )
    # Override the competitor scores so they are explicitly anti-correlated
    # with distance: closest competitor scores lowest.
    object.__setattr__(
        custom_engine_result,
        'competitor_scores',
        (
            CompetitorScore(
                dispensary_id='comp-0',
                overall_score=40.0,
                dimensions_normalized={},
                product_count=200,
            ),
            CompetitorScore(
                dispensary_id='comp-1',
                overall_score=60.0,
                dimensions_normalized={},
                product_count=300,
            ),
            CompetitorScore(
                dispensary_id='comp-2',
                overall_score=80.0,
                dimensions_normalized={},
                product_count=400,
            ),
        ),
    )
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=custom_engine_result))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    persist_updates = [
        e for e in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in e[0] and 'full_report_json' in e[0]
    ]
    sql, args = persist_updates[-1]
    json_arg = next((a for a in args if isinstance(a, str) and '"leaderboard"' in a), None)
    parsed = json.loads(json_arg)
    leaderboard = parsed['leaderboard']

    # Leaderboard array is distance-ordered: comp-0 (closest), comp-1, comp-2.
    assert [r['id'] for r in leaderboard] == ['comp-0', 'comp-1', 'comp-2']
    # But each row's 'rank' field reflects score-based ranking.
    rank_by_id = {r['id']: r['rank'] for r in leaderboard}
    assert rank_by_id['comp-0'] == 3, 'lowest-scoring competitor must rank last'
    assert rank_by_id['comp-1'] == 2
    assert rank_by_id['comp-2'] == 1, 'highest-scoring competitor must rank #1'

    # Teaser top_3 should also be score-ordered, not distance-ordered.
    assert parsed['teaser']['top_3_competitor_names'][0] == 'Competitor 2'
