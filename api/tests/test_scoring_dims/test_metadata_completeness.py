"""Tests for scoring.dimensions.metadata_completeness."""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from api.services.scoring.dimensions.metadata_completeness import DIMENSION, score
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _mk_product(**overrides) -> NormalizedProduct:
    defaults = dict(
        id='p1', name='Blue Dream 3.5g', brand='Example Farms', category='flower',
        size='3.5g', price_cents=4500, thc_pct=24.5,
        description='Classic hybrid flower, lab-tested batch, 24.5% THC disclosed.',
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
    menu = _mk_menu([_mk_product(), _mk_product(id='p2', name='OG Kush 1g', size='1g', price_cents=1500)])
    cohort = [_mk_menu([_mk_product()])]
    r = score(menu, cohort)
    assert r.raw_score >= 70, f'expected >=70, got {r.raw_score}'


def test_bad_data_returns_low_score():
    # Missing brand, no size, no price, no description (all core fields)
    bad = _mk_product(
        brand=None, size=None, price_cents=None,
        description=None, image_url=None, thc_pct=None, in_stock=False,
        name='test placeholder',
    )
    menu = _mk_menu([bad])
    r = score(menu, cohort=[_mk_menu([_mk_product()])])
    assert r.raw_score < 30, f'expected <30, got {r.raw_score}'


def test_evidence_is_json_serializable():
    r = score(_mk_menu([_mk_product()]), cohort=[])
    json.dumps(r.evidence)  # raises if not serializable


def test_deterministic():
    m = _mk_menu([_mk_product()])
    r1 = score(m, cohort=[])
    r2 = score(m, cohort=[])
    assert r1.raw_score == r2.raw_score
    assert r1.evidence == r2.evidence
