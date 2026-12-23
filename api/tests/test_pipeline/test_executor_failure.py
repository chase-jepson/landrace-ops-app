"""Phase 3.3 (test-coverage fix-pass): pipeline executor failure-path tests.

The Phase 32-uat product change retired the auto-refund + 'failed' transition
when paid runs had <10 competitors. As of today the executor ALWAYS
reaches 'completed' from 'paid'/'pending' (per-competitor failures are
logged + scoring degrades gracefully). These tests pin that behavior so
a future regression that re-introduces a global-failure transition (or
silently flips long-tail rural runs to 'failed') gets surfaced loudly.

Also covers state-machine transitions through 'reading' → 'scoring' →
'completed'.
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
    _viable_products,
    comp_id_from,
)


def _status_updates_in_order(sql_log) -> list[str]:
    """Extract status writes against comparison_runs in chronological order.

    Two shapes:
      - `_set_status` parameterizes:  UPDATE comparison_runs SET status = $1
        (status value is in args[0])
      - `_mark_completed` inlines the literal:
        UPDATE comparison_runs SET status = 'completed'
    """
    out: list[str] = []
    for sql, args in sql_log:
        if 'UPDATE comparison_runs' not in sql:
            continue
        if 'SET status = $1' in sql and args:
            out.append(args[0])
            continue
        idx = sql.find("status = '")
        if idx == -1:
            continue
        start = idx + len("status = '")
        end = sql.find("'", start)
        if end == -1:
            continue
        out.append(sql[start:end])
    return out


@pytest.mark.asyncio
async def test_full_cohort_failure_run_still_completes(fake_pool, monkeypatch):
    """Every competitor raises → run still reaches 'completed' (no quality gate).

    Documents the post-32-uat behavior: even when 0 of 15 competitors yield
    a menu, the scoring engine handles the empty-cohort case and the run
    finishes with status='completed'. The 'failed' transition is not
    called from this path (the quality-gate that drove _set_failed was
    removed in the 32-uat product tweak).
    """
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]
    competitors = [_competitor_row(i) for i in range(15)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    def _all_fail(menu_url):
        comp_id = comp_id_from(menu_url)
        raise RuntimeError(f'menu failed for {comp_id}')

    monkeypatch.setattr(executor, 'read_local_menu', _all_fail)
    monkeypatch.setattr(
        executor, 'score_engine_run',
        MagicMock(return_value=_engine_result(0.0)),
    )
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    statuses = _status_updates_in_order(fake_pool.conn.sql_log)
    assert 'completed' in statuses, f'expected completed in {statuses}'
    assert 'failed' not in statuses
    # All 15 competitors got an error-status upsert.
    err_upserts = [
        e for e in fake_pool.conn.sql_log
        if 'INSERT INTO comparison_run_competitors' in e[0]
        and 'error' in e[1]
    ]
    assert len(err_upserts) == 15


@pytest.mark.asyncio
async def test_run_status_transitions_paid_to_completed(fake_pool, monkeypatch):
    """Captures the full sequence: 'reading' → 'scoring' → 'completed'."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]
    competitors = [_competitor_row(i) for i in range(3)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    def _ok(menu_url):
        comp_id = comp_id_from(menu_url)
        return NormalizedMenu(
            dispensary_id=comp_id, source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _ok)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result()))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    statuses = _status_updates_in_order(fake_pool.conn.sql_log)
    # The exact intermediate sequence: reading → scoring → completed.
    assert statuses[0] == 'reading'
    assert 'scoring' in statuses
    assert statuses[-1] == 'completed'


@pytest.mark.asyncio
async def test_partial_failure_marks_only_failing_competitors_as_error(
    fake_pool, monkeypatch,
):
    """5 fail, 10 succeed → run completes; only failing rows have status='error'."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]
    competitors = [_competitor_row(i) for i in range(15)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    failing_ids = {c.id for c in competitors[:5]}

    def _mixed(menu_url):
        comp_id = comp_id_from(menu_url)
        if comp_id in failing_ids:
            raise RuntimeError(f'transient error for {comp_id}')
        return NormalizedMenu(
            dispensary_id=comp_id, source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _mixed)
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result()))
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    upserts = [
        e for e in fake_pool.conn.sql_log
        if 'INSERT INTO comparison_run_competitors' in e[0]
    ]
    error_upserts = [e for e in upserts if 'error' in e[1]]
    ok_upserts = [e for e in upserts if 'ok' in e[1]]
    assert len(error_upserts) == 5
    assert len(ok_upserts) == 10

    statuses = _status_updates_in_order(fake_pool.conn.sql_log)
    assert statuses[-1] == 'completed'
