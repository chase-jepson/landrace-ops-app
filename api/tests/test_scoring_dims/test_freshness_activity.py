"""Tests for scoring.dimensions.freshness_activity."""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest

from api.services.scoring.dimensions.freshness_activity import DIMENSION, score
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
    now = datetime.now(timezone.utc)
    defaults = dict(
        dispensary_id='d1', source='csv',
        read_at=now,
        products=tuple(products),
        last_menu_update_at=now - timedelta(hours=2),
    )
    defaults.update(overrides)
    return NormalizedMenu(**defaults)


def test_empty_menu_returns_zero():
    r = score(_mk_menu([]), cohort=[])
    assert r.dimension == DIMENSION
    assert r.raw_score == 0.0
    assert 'empty_menu' in r.evidence.get('reason', '')


def test_good_data_returns_high_score():
    # Updated <24h ago + 100% in-stock → recency=100, instock=100 → raw=100
    menu = _mk_menu([_mk_product(), _mk_product(id='p2')])
    r = score(menu, cohort=[])
    assert r.raw_score >= 70, f'expected >=70, got {r.raw_score}'


def test_bad_data_returns_low_score():
    # Updated >1 month ago + all out of stock → recency=10, instock=0 → raw=6
    old = datetime.now(timezone.utc) - timedelta(days=60)
    menu = _mk_menu(
        [_mk_product(in_stock=False), _mk_product(id='p2', in_stock=False)],
        last_menu_update_at=old,
    )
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


def test_two_week_old_update_uses_the_age_buckets():
    old = datetime.now(timezone.utc) - timedelta(days=14)  # ~336h → 25
    menu = _mk_menu(
        [_mk_product()],
        last_menu_update_at=old,
    )
    r = score(menu, cohort=[])
    assert r.evidence['recency_score'] == 25.0
    assert r.evidence['age_hours'] is not None


def test_no_signal_at_all_uses_low_neutral_default():
    """Issue #165: when there is no last_menu_update_at,
    the recency subscore drops to 30 (was 50). This widens the spread
    between dark stores and stores with any freshness signal so cohort
    normalization actually differentiates them."""
    menu = _mk_menu(
        [_mk_product()],
        last_menu_update_at=None,
    )
    r = score(menu, cohort=[])
    assert r.evidence['recency_score'] == 30.0
    # raw = 0.6*30 + 0.4*100 = 18 + 40 = 58
    assert r.raw_score == pytest.approx(58.0)


def test_fresh_menu_widely_outscores_no_signal_store():
    """Issue #165: a just-updated store should clearly outscore a dark
    no-signal store on raw subscore so cohort normalization has variance
    to work with."""
    fresh_menu = _mk_menu(
        [_mk_product()],
        last_menu_update_at=datetime.now(timezone.utc),
    )
    dark_menu = _mk_menu(
        [_mk_product()],
        last_menu_update_at=None,
    )
    fresh_raw = score(fresh_menu, cohort=[]).raw_score
    dark_raw = score(dark_menu, cohort=[]).raw_score
    # Spread should be at least 40 raw points so z-score normalization
    # produces meaningful differentiation across a real cohort.
    assert (fresh_raw - dark_raw) >= 40, (
        f'expected >=40 spread, got fresh={fresh_raw} dark={dark_raw}'
    )


def test_cohort_spread_distinguishes_fresh_vs_dark_stores():
    """Issue #165: a cohort split between 5 just-updated stores and 5
    dark stores must have non-trivial raw-score variance. Before the
    fix, every store landed near 58 and normalization collapsed."""
    import statistics
    fresh_raws = [
        score(
            _mk_menu([_mk_product()], last_menu_update_at=datetime.now(timezone.utc)),
            cohort=[],
        ).raw_score
        for _ in range(5)
    ]
    dark_raws = [
        score(
            _mk_menu([_mk_product()], last_menu_update_at=None),
            cohort=[],
        ).raw_score
        for _ in range(5)
    ]
    all_raws = fresh_raws + dark_raws
    spread = max(all_raws) - min(all_raws)
    assert spread >= 30, f'cohort spread too tight: {spread} (raws={all_raws})'
    # Stdev should be well above the previous near-zero variance.
    assert statistics.pstdev(all_raws) > 5


def test_instock_signal_unavailable_when_cohort_flat_at_100():
    """Issue #291: when every menu in scope reports 100% in-stock, the
    signal is structurally missing - the menu defaulted in_stock=True
    rather than tagging real OOS rows. The dimension must fall back to
    recency-only so it neither rewards nor punishes operators for a
    signal we don't have.
    """
    products_all_in_stock = [_mk_product(id=f'p{i}', in_stock=True) for i in range(20)]
    home = _mk_menu(products_all_in_stock)
    cohort = [_mk_menu(products_all_in_stock) for _ in range(4)]

    r = score(home, cohort=cohort)
    assert r.evidence['instock_signal_unavailable'] is True
    # raw should equal recency_score - the in-stock component dropped.
    assert r.raw_score == r.evidence['recency_score']


def test_instock_signal_available_when_cohort_has_real_oos():
    """Issue #291: a single menu in the cohort surfacing OOS rows proves
    the signal is live. The flat-detection must back
    off so the dimension still uses the in-stock component.
    """
    in_stock_only = [_mk_product(id=f'p{i}', in_stock=True) for i in range(20)]
    with_oos = [
        _mk_product(id=f'q{i}', in_stock=False) for i in range(5)
    ] + [_mk_product(id=f'r{i}', in_stock=True) for i in range(15)]

    home = _mk_menu(in_stock_only)
    cohort = [_mk_menu(with_oos), _mk_menu(in_stock_only), _mk_menu(in_stock_only)]

    r = score(home, cohort=cohort)
    assert r.evidence['instock_signal_unavailable'] is False
    # Home stays on the 0.6 recency + 0.4 instock blend.
    expected = 0.6 * r.evidence['recency_score'] + 0.4 * r.evidence['instock_score']
    assert r.raw_score == pytest.approx(expected, abs=0.01)


def test_instock_signal_unavailable_skips_when_single_menu():
    """A single 100% menu is one healthy store, not a structural gap.
    Flat-detection requires at least 2 menus in scope (issue #291).
    """
    in_stock_only = [_mk_product(id=f'p{i}', in_stock=True) for i in range(20)]
    home = _mk_menu(in_stock_only)
    r = score(home, cohort=[])
    assert r.evidence['instock_signal_unavailable'] is False
