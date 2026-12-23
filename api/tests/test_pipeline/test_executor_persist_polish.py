"""Persist-layer polish tests for ``_persist_results`` (#355).

H2: freshness_activity evidence must not carry instock_ratio / instock_score
when ``instock_signal_unavailable`` is truthy - the paid view would render
three numbers that contradict each other (a flat 1.0 ratio is a default
default, not a measurement, and the dimension does not score on it).

L2: a dimension's ``top_performer`` is suppressed when the top performer's
score equals the cohort median (a heavily-tied cohort), so the FE never
renders a degenerate "best = average" stat.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from api.services.pipeline import executor
from api.services.scoring.types import (
    CompetitorScore,
    DimensionResult,
    EngineResult,
    NormalizedMenu,
    NormalizedProduct,
)


def _menu(dispensary_id: str, *, n: int = 60) -> NormalizedMenu:
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(
            NormalizedProduct(
                id=f'{dispensary_id}-p{i}', name=f'P{i}', brand='B',
                category='flower', size='3.5g', price_cents=3000 + i,
                thc_pct=20.0, description='ok', image_url='https://x/p.png',
                in_stock=True,
            )
            for i in range(n)
        ),
    )


def _competitor_row(i: int):
    from api.services.selection.competitors import CompetitorRow
    return CompetitorRow(
        id=f'comp-{i}',
        name=f'Competitor {i}',
        menu_url=None,
        latitude=40.0 + i * 0.01,
        longitude=-105.0,
        miles=float(i + 1),
        parent_brand_id=None,
    )


async def _persist_and_load(fake_pool, engine_result, competitors, cohort_menus,
                            home_menu):
    await executor._persist_results(
        fake_pool,
        'run-uuid-1',
        engine_result,
        competitors,
        cohort_menus=cohort_menus,
        home_menu=home_menu,
        home_state='CA',
        home_store_name='Home Store',
    )
    persist_calls = [
        args for sql, args in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql and 'SET full_report_json' in sql
    ]
    assert persist_calls, 'expected a persist-report UPDATE'
    return json.loads(persist_calls[-1][0])


def _dims():
    return tuple(
        DimensionResult(dimension=name, raw_score=50.0, evidence={'n': i})
        for i, name in enumerate((
            'metadata_completeness', 'content_quality',
            'pricing_competitiveness', 'polish_hygiene', 'catalog_breadth',
            'freshness_activity', 'merchandising', 'compliance_signals',
        ))
    )


# ---------------------------------------------------------------------------
# H2: in-stock numbers omitted when the signal is unavailable.
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_freshness_evidence_omits_instock_when_signal_unavailable(fake_pool):
    """H2 (#355): a freshness evidence dict carrying
    instock_signal_unavailable=True must NOT persist instock_ratio or
    instock_score - the FE would otherwise render a flat 1.0 / 100.0
    alongside the "signal unavailable" caveat."""
    dims = list(_dims())
    # Replace the freshness dimension with one carrying the unavailable flag
    # plus the (suppressible) instock figures.
    dims[5] = DimensionResult(
        dimension='freshness_activity',
        raw_score=50.0,
        evidence={
            'age_hours': 12.0,
            'instock_ratio': 1.0,
            'recency_score': 90.0,
            'instock_score': 100.0,
            'instock_signal_unavailable': True,
        },
    )
    engine_result = EngineResult(
        rubric_version='sha:test',
        dimensions=tuple(dims),
        normalized={d.dimension: 50.0 for d in dims},
        overall_score=50.0,
        competitor_scores=(),
    )
    blob = await _persist_and_load(
        fake_pool, engine_result, [], [], _menu('home'),
    )
    freshness = next(
        d for d in blob['dimensions'] if d['dimension'] == 'freshness_activity'
    )
    ev = freshness['evidence']
    assert ev['instock_signal_unavailable'] is True
    assert 'instock_ratio' not in ev
    assert 'instock_score' not in ev
    # The signal we DO score on (recency) stays.
    assert ev['recency_score'] == 90.0


@pytest.mark.asyncio
async def test_freshness_evidence_keeps_instock_when_signal_available(fake_pool):
    """When the in-stock signal IS available the figures are preserved -
    the strip only applies to the unavailable case."""
    dims = list(_dims())
    dims[5] = DimensionResult(
        dimension='freshness_activity',
        raw_score=70.0,
        evidence={
            'age_hours': 6.0,
            'instock_ratio': 0.82,
            'recency_score': 88.0,
            'instock_score': 82.0,
            'instock_signal_unavailable': False,
        },
    )
    engine_result = EngineResult(
        rubric_version='sha:test',
        dimensions=tuple(dims),
        normalized={d.dimension: 60.0 for d in dims},
        overall_score=60.0,
        competitor_scores=(),
    )
    blob = await _persist_and_load(
        fake_pool, engine_result, [], [], _menu('home'),
    )
    freshness = next(
        d for d in blob['dimensions'] if d['dimension'] == 'freshness_activity'
    )
    ev = freshness['evidence']
    assert ev['instock_ratio'] == 0.82
    assert ev['instock_score'] == 82.0


# ---------------------------------------------------------------------------
# L2: top performer suppressed when its score equals the cohort median.
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_top_performer_suppressed_when_score_equals_cohort_median(fake_pool):
    """L2 (#355): in a heavily-tied cohort the best score equals the
    cohort median. Showing "best at X" when best == median reads as
    "best = average", so the top_performer must be suppressed (None)."""
    dims = _dims()
    # Build a cohort where every competitor scores 75.0 on metadata, so the
    # cohort median == top performer == 75.0 (degenerate tie).
    competitors = [_competitor_row(i) for i in range(3)]
    cohort_menus = [_menu(c.id, n=300) for c in competitors]
    competitor_scores = tuple(
        CompetitorScore(
            dispensary_id=c.id,
            overall_score=60.0,
            dimensions_normalized={d.dimension: 75.0 for d in dims},
            product_count=300,
        )
        for c in competitors
    )
    engine_result = EngineResult(
        rubric_version='sha:test',
        dimensions=dims,
        normalized={d.dimension: 50.0 for d in dims},
        overall_score=50.0,
        competitor_scores=competitor_scores,
    )
    blob = await _persist_and_load(
        fake_pool, engine_result, competitors, cohort_menus, _menu('home'),
    )
    metadata = next(
        d for d in blob['dimensions']
        if d['dimension'] == 'metadata_completeness'
    )
    # Cohort median is 75.0 and the top performer also scores 75.0 -> degenerate.
    assert metadata['cohort_median'] == 75.0
    assert metadata['top_performer'] is None


@pytest.mark.asyncio
async def test_top_performer_kept_when_above_cohort_median(fake_pool):
    """When the top performer beats the cohort median the stat is real
    and must be preserved."""
    dims = _dims()
    competitors = [_competitor_row(i) for i in range(3)]
    cohort_menus = [_menu(c.id, n=300) for c in competitors]
    # Spread the scores so median (60) < top (90): a real "best" exists.
    score_values = [50.0, 60.0, 90.0]
    competitor_scores = tuple(
        CompetitorScore(
            dispensary_id=c.id,
            overall_score=60.0,
            dimensions_normalized={d.dimension: score_values[i] for d in dims},
            product_count=300,
        )
        for i, c in enumerate(competitors)
    )
    engine_result = EngineResult(
        rubric_version='sha:test',
        dimensions=dims,
        normalized={d.dimension: 55.0 for d in dims},
        overall_score=55.0,
        competitor_scores=competitor_scores,
    )
    blob = await _persist_and_load(
        fake_pool, engine_result, competitors, cohort_menus, _menu('home'),
    )
    metadata = next(
        d for d in blob['dimensions']
        if d['dimension'] == 'metadata_completeness'
    )
    assert metadata['cohort_median'] == 60.0
    assert metadata['top_performer'] is not None
    assert metadata['top_performer']['score'] == 90.0


@pytest.mark.asyncio
@pytest.mark.parametrize('weights,shown', [
    ({'pricing_competitiveness': 0.5, 'polish_hygiene': 0.5}, 0.5),
    # Custom weights: a share of 0 tells the report to show no share at all.
    ({'pricing_competitiveness': 0.7, 'polish_hygiene': 0.3}, 0.0),
])
async def test_report_never_shows_a_wrong_weight(
    fake_pool, monkeypatch, weights, shown,
):
    from api.tests.test_pipeline.test_executor_happy import _engine_result

    monkeypatch.setattr(executor, 'load_weights', lambda: weights)
    report = await _persist_and_load(
        fake_pool, _engine_result(80.0), [], [], _menu('home'),
    )
    assert report['dimensions'], 'the fixture must have dimensions'
    assert {d['weight'] for d in report['dimensions']} == {shown}
