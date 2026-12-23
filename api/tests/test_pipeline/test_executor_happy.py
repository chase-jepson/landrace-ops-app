"""Happy-path + Pitfall 5 tests for run_pipeline (Plan 32-10 Task 2)."""
from __future__ import annotations

import json
from dataclasses import replace
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from api.services.scoring.types import (
    CompetitorScore,
    DimensionResult,
    EngineResult,
    NormalizedMenu,
    NormalizedProduct,
)


# ---------------------------------------------------------------------------
# Fixture factories
# ---------------------------------------------------------------------------


def _home_menu(products: int = 30) -> NormalizedMenu:
    # Default product count of 30 keeps every existing test above the
    # MIN_SKUS_FOR_REPORT short-circuit (issue #285). Tests that
    # specifically need to exercise the empty-menu path pass products=0.
    return NormalizedMenu(
        dispensary_id='home-uuid-1',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(
            NormalizedProduct(
                id=f'hp{i}', name=f'Home Product {i}', brand='HomeBrand',
                category='flower', size='3.5g', price_cents=3500 + i,
                thc_pct=22.0, description='nice', image_url='https://x/h.png',
                in_stock=True,
            )
            for i in range(products)
        ),
    )


def comp_id_from(menu_url: str) -> str:
    return menu_url.removeprefix('local://').removesuffix('.csv')


def _competitor_row(i: int, *, has_menu: bool = True):
    '''Return a CompetitorRow-like dataclass for mocked select_nearest.'''
    from api.services.selection.competitors import CompetitorRow
    return CompetitorRow(
        id=f'comp-{i}',
        name=f'Competitor {i}',
        menu_url=f'local://comp-{i}.csv' if has_menu else None,
        latitude=40.0 + i * 0.01,
        longitude=-105.0,
        miles=float(i),
        parent_brand_id=None,
    )


def _viable_products(comp_id: str, *, n: int = 60) -> tuple:
    """Build a tuple of `n` NormalizedProducts for a competitor's menu.

    Defaults to 60 (above the executor's MIN_VIABLE_PRODUCTS=50 threshold)
    so the cohort-replacement loop accepts the menu as viable. Tests that
    want to simulate a thin-menu replacement should pass `n` below 50.
    """
    return tuple(
        NormalizedProduct(
            id=f'{comp_id}-p{i}', name=f'Prod {i}', brand='X',
            category='flower', size='3.5g', price_cents=3000 + i,
            thc_pct=20.0, description='ok', image_url=None, in_stock=True,
        )
        for i in range(n)
    )


def _engine_result(
    overall: float = 78.3,
    competitor_slugs: tuple[str, ...] = tuple(
        f'comp-{i}' for i in range(12)
    ),
) -> EngineResult:
    dims = tuple(
        DimensionResult(
            dimension=name,
            raw_score=overall,
            evidence={'n': i},
        )
        for i, name in enumerate((
            'metadata_completeness', 'content_quality', 'pricing_competitiveness',
            'polish_hygiene', 'catalog_breadth', 'freshness_activity',
            'merchandising', 'compliance_signals',
        ))
    )
    # PR 5.11 (#283): the executor now drops leaderboard rows where the
    # engine produced no CompetitorScore (so the cohort denominator on
    # cover, rank, and box plot all agree). Tests that monkeypatch
    # score_engine_run need to ship competitor_scores in lock-step with
    # the cohort, otherwise the leaderboard ends up empty.
    competitor_scores = tuple(
        CompetitorScore(
            dispensary_id=slug,
            overall_score=overall - 5.0 - i,
            dimensions_normalized={d.dimension: overall for d in dims},
            product_count=200 + i,
        )
        for i, slug in enumerate(competitor_slugs)
    )
    return EngineResult(
        rubric_version='sha:0000',
        dimensions=dims,
        normalized={d.dimension: overall for d in dims},
        overall_score=overall,
        competitor_scores=competitor_scores,
    )


def _run_row(
    *,
    tier: str = 'paid',
    home_menu: NormalizedMenu | None = None,
    home_state: str | None = 'CA',
) -> dict:
    menu = home_menu or _home_menu()
    menu_json = {
        'dispensary_id': menu.dispensary_id,
        'source': menu.source,
        'read_at': menu.read_at.isoformat(),
        'products': [
            {
                'id': p.id, 'name': p.name, 'brand': p.brand, 'category': p.category,
                'size': p.size, 'price_cents': p.price_cents, 'thc_pct': p.thc_pct,
                'description': p.description, 'image_url': p.image_url,
                'in_stock': p.in_stock,
            }
            for p in menu.products
        ],
        'last_menu_update_at': None,
    }
    return {
        'id': 'run-uuid-1',
        'user_id': 'user-uuid-1',
        'home_dispensary_id': menu.dispensary_id,
        'tier': tier,
        'status': 'paid' if tier == 'paid' else 'pending',
        'full_report_json': menu_json,
        'emails_sent': [{'kind': 'created', 'email': 'op@example.com'}],
        # PR 4.1 (#156): JOINed from dispensaries.state in the executor's
        # SELECT so the persisted report can carry the maturity tier.
        'home_state': home_state,
    }


# ---------------------------------------------------------------------------
# Happy path
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_happy_path_reads_scores_persists_emails(fake_pool, monkeypatch):
    '''Test 1: paid run with 15 competitors → all succeed → score → persist
    → send_run_completed. (32-uat: refund path removed; every paid run
    always hits send_run_completed.)'''
    from api.services.pipeline import executor

    # Seed the run row.
    fake_pool.conn.fetch_rows = [_run_row(tier='paid')]

    # Mock select_nearest → 15 competitors.
    competitors = [_competitor_row(i) for i in range(15)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    # Every store has a viable NormalizedMenu (>= 50 products).
    def _fake_read(menu_url):
        comp_id = comp_id_from(menu_url)
        return NormalizedMenu(
            dispensary_id=comp_id,
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _fake_read)

    # Mock scoring engine.
    monkeypatch.setattr(executor, 'score_engine_run', MagicMock(return_value=_engine_result(78.3)))

    # Mock email.
    send_completed = AsyncMock()
    monkeypatch.setattr(executor, 'send_run_completed', send_completed)

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # send_run_completed called once (refund path retired 32-uat).
    assert send_completed.await_count == 1

    # Final status UPDATE: ... status = 'completed'
    completed_updates = [
        e for e in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in e[0] and "'completed'" in e[0]
    ]
    assert len(completed_updates) >= 1


@pytest.mark.asyncio
async def test_home_menu_comes_from_the_run_row(fake_pool, monkeypatch):
    """The home menu is in comparison_runs. Only competitor files are read."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid', home_menu=_home_menu(products=30))]
    competitors = [_competitor_row(i) for i in range(12)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    seen_urls: list[str] = []

    def _fake_read(menu_url):
        comp_id = comp_id_from(menu_url)
        seen_urls.append(menu_url)
        return NormalizedMenu(
            dispensary_id=comp_id,
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _fake_read)
    score = MagicMock(return_value=_engine_result())
    monkeypatch.setattr(executor, 'score_engine_run', score)
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # Issue #46: the executor stops at 10 viable competitors, not all 12.
    assert seen_urls == [f'local://comp-{i}.csv' for i in range(10)]
    home = score.call_args.args[0]
    assert (home.dispensary_id, len(home.products)) == ('home-uuid-1', 30)


# ---------------------------------------------------------------------------
# PR 4.1 (#156, #209): market-maturity context lands on the persisted report.
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_persisted_report_includes_market_context(fake_pool, monkeypatch):
    """The persisted full_report_json must carry a market_context block keyed
    off the home dispensary's state (JOINed in the executor's SELECT). For a
    NJ home store the tier should be 'emerging'."""
    from api.services.pipeline import executor

    fake_pool.conn.fetch_rows = [_run_row(tier='paid', home_state='NJ')]

    competitors = [_competitor_row(i) for i in range(15)]
    monkeypatch.setattr(executor, 'select_nearest', AsyncMock(return_value=competitors))

    def _fake_read(menu_url):
        comp_id = comp_id_from(menu_url)
        return NormalizedMenu(
            dispensary_id=comp_id,
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=_viable_products(comp_id),
        )

    monkeypatch.setattr(executor, 'read_local_menu', _fake_read)
    monkeypatch.setattr(
        executor, 'score_engine_run',
        MagicMock(return_value=_engine_result(78.3)),
    )
    monkeypatch.setattr(executor, 'send_run_completed', AsyncMock())

    await executor.run_pipeline(fake_pool, 'run-uuid-1')

    # Locate the UPDATE that lands full_report_json (the persist call —
    # executor.py:_persist_full_report style — passes the JSON as the
    # first argument).
    persist_calls = [
        args for sql, args in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql
        and 'SET full_report_json' in sql
    ]
    assert persist_calls, 'expected a persist-report UPDATE'
    blob = json.loads(persist_calls[-1][0])
    assert 'market_context' in blob, blob.keys()
    market_context = blob['market_context']
    assert market_context['state'] == 'NJ'
    assert market_context['tier'] == 'emerging'
    assert market_context['tier_label'] == 'Emerging'
    assert '50-100% above' in market_context['pricing_note']
