"""Tests for scoring.dimensions.merchandising."""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from api.services.scoring.dimensions.merchandising import DIMENSION, score
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _mk_product(**overrides) -> NormalizedProduct:
    defaults = dict(
        id='p1', name='Blue Dream 3.5g', brand='Example Farms', category='flower',
        size='3.5g', price_cents=4500, thc_pct=24.5,
        description='Classic hybrid flower.',
        image_url='https://example.com/bd.jpg', in_stock=True,
    )
    defaults.update(overrides)
    return NormalizedProduct(**defaults)


def _mk_menu(products, **overrides) -> NormalizedMenu:
    defaults = dict(
        dispensary_id='d1', source='csv',
        read_at=datetime(2026, 4, 20, 12, 0, tzinfo=timezone.utc),
        products=tuple(products),
        last_menu_update_at=datetime(2026, 4, 20, 10, 0, tzinfo=timezone.utc),
    )
    defaults.update(overrides)
    return NormalizedMenu(**defaults)


def test_empty_menu_returns_zero():
    r = score(_mk_menu([]), cohort=[])
    assert r.dimension == DIMENSION
    assert r.raw_score == 0.0
    assert 'empty_menu' in r.evidence.get('reason', '')


def test_good_data_returns_high_score():
    # 8 distinct brands + THC bands low/mid/high + all branded
    products = []
    # low THC band (<15)
    products.append(_mk_product(id='p1', brand='B1', thc_pct=10.0))
    # mid THC band (15-25)
    products.append(_mk_product(id='p2', brand='B2', thc_pct=20.0))
    # high THC band (>25)
    products.append(_mk_product(id='p3', brand='B3', thc_pct=30.0))
    for i in range(4, 9):
        products.append(_mk_product(id=f'p{i}', brand=f'B{i}', thc_pct=22.0))
    menu = _mk_menu(products)
    r = score(menu, cohort=[])
    assert r.raw_score >= 70, f'expected >=70, got {r.raw_score}'


def test_bad_data_returns_low_score():
    # No brands, only one THC band
    bad = [_mk_product(id=f'p{i}', brand=None, thc_pct=22.0) for i in range(3)]
    menu = _mk_menu(bad)
    r = score(menu, cohort=[])
    assert r.raw_score < 30, f'expected <30, got {r.raw_score}'


def test_evidence_is_json_serializable():
    r = score(_mk_menu([_mk_product()]), cohort=[])
    json.dumps(r.evidence)


def test_deterministic():
    m = _mk_menu([_mk_product()])
    r1 = score(m, cohort=[])
    r2 = score(m, cohort=[])
    assert r1.raw_score == r2.raw_score
    assert r1.evidence == r2.evidence
