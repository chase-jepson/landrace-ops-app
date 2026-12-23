"""Tests for engine.run — orchestrator + cohort normalization + overall = weighted sum."""
from __future__ import annotations

import json
from dataclasses import asdict
from datetime import datetime, timezone

import pytest

from api.services.scoring.engine import run
from api.services.scoring.rubric_version import load_weights
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _mk_product(**o):
    d = dict(
        id='p1', name='Blue Dream 3.5g', brand='Example Farms', category='flower',
        size='3.5g', price_cents=4500, thc_pct=24.5,
        description='Classic hybrid flower, lab-tested batch.',
        image_url='https://example.com/x.jpg', in_stock=True,
    )
    d.update(o)
    return NormalizedProduct(**d)


def _mk_menu(dispensary_id, products, **o):
    d = dict(
        dispensary_id=dispensary_id, source='csv',
        read_at=datetime(2026, 4, 20, 12, 0, tzinfo=timezone.utc),
        products=tuple(products),
        last_menu_update_at=datetime(2026, 4, 20, 10, 0, tzinfo=timezone.utc),
    )
    d.update(o)
    return NormalizedMenu(**d)


def test_returns_engine_result_with_eight_dimensions():
    menu = _mk_menu('d1', [_mk_product()])
    r = run(menu, cohort=[menu], git_sha='abc1234567')
    assert len(r.dimensions) == 8
    assert 0.0 <= r.overall_score <= 100.0
    assert r.rubric_version.startswith('abc1234567:')


def test_single_cohort_std_zero_uses_raw():
    menu = _mk_menu('d1', [_mk_product()])
    r = run(menu, cohort=[menu], git_sha='abc')
    for d in r.dimensions:
        assert r.normalized[d.dimension] == d.raw_score


def test_leader_outscores_laggard():
    leader = _mk_menu('d_leader', [_mk_product(), _mk_product(id='p2', name='OG 1g', size='1g', price_cents=1500)])
    laggard = _mk_menu('d_lag', [_mk_product(
        id='p3', name='test', brand=None, description=None, image_url=None, thc_pct=None, in_stock=False,
    )])
    mid1 = _mk_menu('d_mid1', [_mk_product(id='m1', brand='MidBrand')])
    mid2 = _mk_menu('d_mid2', [_mk_product(id='m2', brand='MidBrand2')])
    mid3 = _mk_menu('d_mid3', [_mk_product(id='m3', brand='MidBrand3')])
    cohort = [leader, laggard, mid1, mid2, mid3]

    leader_result = run(leader, cohort, git_sha='abc')
    laggard_result = run(laggard, cohort, git_sha='abc')
    assert leader_result.overall_score > laggard_result.overall_score


def test_weighted_sum_matches_overall():
    menu = _mk_menu('d1', [_mk_product()])
    r = run(menu, cohort=[menu], git_sha='abc')
    weights = load_weights()
    expected = sum(weights[d] * r.normalized[d] for d in weights)
    assert abs(r.overall_score - expected) < 1e-9


def test_engine_result_json_serializable():
    menu = _mk_menu('d1', [_mk_product()])
    r = run(menu, cohort=[menu], git_sha='abc')
    # Drop the `dimensions` tuple (dataclass of dataclass) — serialize its asdict form.
    payload = {
        'rubric_version': r.rubric_version,
        'dimensions': [asdict(d) for d in r.dimensions],
        'normalized': r.normalized,
        'overall_score': r.overall_score,
    }
    json.dumps(payload)  # raises if not serializable
