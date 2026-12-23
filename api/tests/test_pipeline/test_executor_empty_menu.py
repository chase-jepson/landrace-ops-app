"""Issue #285: empty home menu must not produce a scored report.

An empty home menu would otherwise get a score, an action plan, and an
impossible rank.

These tests pin the short-circuit: when the home menu has fewer than
MIN_SKUS_FOR_REPORT (25) SKUs, run_pipeline writes a sentinel
full_report_json with menu_status='empty_menu', flags error_code, and
marks the run completed without running the scoring engine.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _menu(n_products: int) -> NormalizedMenu:
    return NormalizedMenu(
        dispensary_id='home-uuid-1',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(
            NormalizedProduct(
                id=f'p{i}', name=f'P{i}', brand='B', category='flower',
                size='3.5g', price_cents=3500, thc_pct=22.0,
                description='nice', image_url=None, in_stock=True,
            )
            for i in range(n_products)
        ),
    )


def _run_row(menu: NormalizedMenu) -> dict:
    return {
        'id': 'run-empty-1',
        'user_id': 'user-1',
        'home_dispensary_id': menu.dispensary_id,
        'tier': 'paid',
        'status': 'paid',
        'full_report_json': {
            'dispensary_id': menu.dispensary_id,
            'source': menu.source,
            'read_at': menu.read_at.isoformat(),
            'products': [
                {'id': p.id, 'name': p.name, 'category': p.category}
                for p in menu.products
            ],
        },
        'home_menu_seed': None,
        'emails_sent': [],
        'home_state': 'CA',
    }


@pytest.mark.asyncio
async def test_empty_home_menu_short_circuits_pipeline(fake_pool, monkeypatch):
    """A 0-SKU home menu writes the empty-menu sentinel and skips scoring."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(_menu(0))]

    # Track whether scoring was ever invoked - it should not be.
    from unittest.mock import MagicMock

    score_spy = MagicMock()
    monkeypatch.setattr(executor, 'score_engine_run', score_spy)

    # Track whether select_nearest was invoked - it should not be either,
    # since we short-circuit before fanning out to competitors.
    from unittest.mock import AsyncMock

    select_spy = AsyncMock(return_value=[])
    monkeypatch.setattr(executor, 'select_nearest', select_spy)

    await executor.run_pipeline(fake_pool, 'run-empty-1')

    assert not score_spy.called, 'scoring engine should not run on empty menu'
    assert not select_spy.called, 'competitor selection should not run on empty menu'

    # Inspect the UPDATE statement that landed the empty-menu sentinel.
    updates = [
        (sql, args)
        for sql, args in fake_pool.conn.sql_log
        if 'full_report_json' in sql.lower() and 'empty_home_menu' in sql.lower()
    ]
    assert len(updates) == 1
    _sql, args = updates[0]
    payload = json.loads(args[0])
    assert payload['menu_status'] == 'empty_menu'
    assert payload['home_product_count'] == 0
    assert payload['dimensions'] == []
    assert payload['leaderboard'] == []
    assert payload['improvements'] == []
    assert payload['cohort_summary']['cohort_size'] == 0
    assert payload['home_summary']['product_count'] == 0


@pytest.mark.asyncio
async def test_below_threshold_home_menu_short_circuits(fake_pool, monkeypatch):
    """A home menu with 24 SKUs (below MIN_SKUS_FOR_REPORT=25) short-circuits."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(_menu(24))]

    from unittest.mock import MagicMock, AsyncMock

    monkeypatch.setattr(executor, 'score_engine_run', MagicMock())
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=[]))

    await executor.run_pipeline(fake_pool, 'run-empty-1')

    # The sentinel payload should reflect the actual count, not 0.
    updates = [
        (sql, args)
        for sql, args in fake_pool.conn.sql_log
        if 'full_report_json' in sql.lower() and 'empty_home_menu' in sql.lower()
    ]
    assert len(updates) == 1
    payload = json.loads(updates[0][1][0])
    assert payload['home_product_count'] == 24


def test_threshold_constant_is_25():
    """The threshold itself is load-bearing: a smaller value would let
    obviously-thin menus through; a larger value would falsely tag real
    boutique stores. 25 is the value from a review.
    Pin it so future changes go through code review."""
    from api.services.pipeline.executor import MIN_SKUS_FOR_REPORT
    assert MIN_SKUS_FOR_REPORT == 25
