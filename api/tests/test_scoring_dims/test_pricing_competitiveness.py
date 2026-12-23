"""Tests for scoring.dimensions.pricing_competitiveness (IQR winsorization per D-13)."""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from api.services.scoring.dimensions.pricing_competitiveness import DIMENSION, score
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


def test_far_below_cohort_is_low_score_pr_5_2():
    """PR 5.2 (#166): under-pricing the cohort by a large margin is a
    deliberate Value-Volume positioning chassis, NOT an objectively good
    score on a "competitiveness" dimension. The symmetric rubric scores
    it the same as the equivalent over-pricing case.
    """
    cohort = [_mk_menu([_mk_product(price_cents=6000 + i * 100)], dispensary_id=f'c{i}')
              for i in range(6)]
    menu = _mk_menu([_mk_product(price_cents=3000)])  # ~50% cheaper than ~$62.50 bench
    r = score(menu, cohort)
    # 50% deviation -> raw score floored at 0 by the symmetric rubric.
    assert r.raw_score < 20, f'expected <20, got {r.raw_score}'
    # Sign convention: positive = home more expensive; cheap home -> negative.
    assert r.evidence['avg_delta_pct_vs_cohort'] < 0


def test_far_above_cohort_is_low_score():
    """PR 5.2 (#166): over-pricing far above the cohort scores symmetric
    to far below. Both are deliberate positioning, neither is objectively
    great on the competitiveness dimension.
    """
    cohort = [_mk_menu([_mk_product(price_cents=2000 + i * 100)], dispensary_id=f'c{i}')
              for i in range(6)]
    menu = _mk_menu([_mk_product(price_cents=9000)])  # 4x the cohort bench
    r = score(menu, cohort)
    assert r.raw_score < 30, f'expected <30, got {r.raw_score}'
    # Sign convention: positive = home is more expensive than cohort.
    assert r.evidence['avg_delta_pct_vs_cohort'] > 0


def test_evidence_is_json_serializable():
    r = score(_mk_menu([_mk_product()]), cohort=[_mk_menu([_mk_product()], dispensary_id='c0')])
    json.dumps(r.evidence)


def test_deterministic():
    m = _mk_menu([_mk_product()])
    cohort = [_mk_menu([_mk_product()], dispensary_id='c0')]
    r1 = score(m, cohort=cohort)
    r2 = score(m, cohort=cohort)
    assert r1.raw_score == r2.raw_score
    assert r1.evidence == r2.evidence


def test_empty_cohort_returns_neutral():
    r = score(_mk_menu([_mk_product()]), cohort=[])
    assert r.raw_score == 50.0
    assert r.evidence['reason'] == 'empty_cohort'


def test_outlier_is_winsorized():
    # Cohort has a 1000x outlier price; winsorization must keep benchmark near $45.
    normal = [_mk_menu([_mk_product(price_cents=4500 + i * 100)], dispensary_id=f'n{i}')
              for i in range(-3, 4)]
    outlier_menu = _mk_menu([_mk_product(price_cents=4_500_000)], dispensary_id='outlier')
    cohort = normal + [outlier_menu]
    menu = _mk_menu([_mk_product(price_cents=4500)])
    r = score(menu, cohort)
    # Without winsorization, benchmark would be pulled way up and the menu would
    # look like an extreme value-position chassis under the symmetric rubric.
    # With winsorization, benchmark stays ~$45-46 and score stays near 50 (parity).
    assert 40.0 <= r.raw_score <= 60.0, f'winsorization failed, got {r.raw_score}'


# PR 5.2 (#166, #182): symmetric scoring around parity. The
# tolerance band is +/- 3-12% by tier;
# deviation beyond that is deliberate positioning, not "broken."
def test_pricing_parity_scores_50():
    """Home exactly at cohort median scores 50 (the parity neutral)."""
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    menu = _mk_menu([_mk_product(price_cents=5000)])
    r = score(menu, cohort)
    assert r.raw_score == pytest.approx(50.0, abs=0.5)
    assert r.evidence['avg_delta_pct_vs_cohort'] == pytest.approx(0.0, abs=0.5)


def test_pricing_minus_4pct_scores_in_parity_band():
    """Home 4% below cohort sits in the 40-50 parity tolerance band."""
    # bench $50, home $48 -> delta -4%
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    menu = _mk_menu([_mk_product(price_cents=4800)])
    r = score(menu, cohort)
    assert 40.0 <= r.raw_score <= 50.0, f'expected 40-50 band, got {r.raw_score}'
    # Sign: home cheaper -> negative.
    assert r.evidence['avg_delta_pct_vs_cohort'] < 0


def test_pricing_minus_15pct_scores_in_value_chassis_band():
    """PR 5.2 (#166): home 15% below cohort is a Value-Volume chassis,
    not an objectively good "competitiveness" score. Symmetric rubric
    scores it in the 20-30 deliberate-positioning band.
    """
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    menu = _mk_menu([_mk_product(price_cents=4250)])  # -15%
    r = score(menu, cohort)
    assert 20.0 <= r.raw_score <= 35.0, f'expected 20-35 band, got {r.raw_score}'
    assert r.evidence['avg_delta_pct_vs_cohort'] < 0


def test_pricing_plus_15pct_scores_in_premium_chassis_band():
    """Home 15% above cohort is a deliberate Premium chassis; same band as
    the 15% below case.
    """
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    menu = _mk_menu([_mk_product(price_cents=5750)])  # +15%
    r = score(menu, cohort)
    assert 20.0 <= r.raw_score <= 35.0, f'expected 20-35 band, got {r.raw_score}'
    assert r.evidence['avg_delta_pct_vs_cohort'] > 0


def test_pricing_sign_convention_positive_is_more_expensive():
    """PR 5.2 (#168): avg_delta_pct_vs_cohort positive = home more expensive."""
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    expensive_home = _mk_menu([_mk_product(price_cents=6000)])
    cheap_home = _mk_menu([_mk_product(price_cents=4000)])
    r_expensive = score(expensive_home, cohort)
    r_cheap = score(cheap_home, cohort)
    assert r_expensive.evidence['avg_delta_pct_vs_cohort'] > 0
    assert r_cheap.evidence['avg_delta_pct_vs_cohort'] < 0
    # Old field is gone; the rubric version bump signals the contract change.
    assert 'avg_delta_pct' not in r_expensive.evidence


# ---------------------------------------------------------------------------
# Issue #288: saturated-market floor-leak penalty.
# ---------------------------------------------------------------------------


def test_saturated_market_penalizes_below_cohort_harder_than_symmetric():
    """Issue #288: in saturated markets (CA / OR / CO), matching the
    cohort median is matching a race-to-the-bottom. A 10% below-cohort
    home must score LOWER under the saturated tier than under the
    legacy symmetric formula. In those markets the model
    teaches floor-holding over median-chase in those markets.
    """
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    home = _mk_menu([_mk_product(price_cents=4500)])  # 10% below cohort
    r_symmetric = score(home, cohort)
    r_saturated = score(home, cohort, market_tier='saturated')
    assert r_saturated.raw_score < r_symmetric.raw_score, (
        f'saturated tier must apply a floor-leak penalty: '
        f'symmetric={r_symmetric.raw_score}, saturated={r_saturated.raw_score}'
    )
    # The raw at -10% under the saturated 3x slope is 50 - 30 = 20.
    assert 15.0 <= r_saturated.raw_score <= 25.0, (
        f'expected ~20 under saturated tier, got {r_saturated.raw_score}'
    )
    assert r_saturated.evidence['saturated_floor_penalty_applied'] is True


def test_saturated_market_does_not_penalize_above_cohort_extra():
    """Issue #288: holding ABOVE cohort in a saturated market is the
    floor-holding move - the new tier-aware logic
    must not punish it. Stays on the legacy symmetric slope.
    """
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    home = _mk_menu([_mk_product(price_cents=5500)])  # 10% above cohort
    r_symmetric = score(home, cohort)
    r_saturated = score(home, cohort, market_tier='saturated')
    assert r_saturated.raw_score == pytest.approx(
        r_symmetric.raw_score, abs=0.01
    ), (
        f'above-cohort in saturated must match symmetric: '
        f'symmetric={r_symmetric.raw_score}, saturated={r_saturated.raw_score}'
    )
    assert r_saturated.evidence['saturated_floor_penalty_applied'] is False


def test_emerging_tier_keeps_legacy_symmetric_behavior():
    """Issue #288: emerging markets (NJ, NY) keep the legacy symmetric
    scoring so a premium positioning window (12-24 months while supply
    scales) stays unpunished.
    """
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    home = _mk_menu([_mk_product(price_cents=4500)])  # 10% below
    r_symmetric = score(home, cohort)
    r_emerging = score(home, cohort, market_tier='emerging')
    assert r_emerging.raw_score == pytest.approx(
        r_symmetric.raw_score, abs=0.01
    )
    assert r_emerging.evidence['saturated_floor_penalty_applied'] is False


def test_saturated_at_parity_is_unchanged():
    """Issue #288: at parity (avg_delta=0) the penalty has nothing to
    bite. Score stays at 50.
    """
    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    home = _mk_menu([_mk_product(price_cents=5000)])
    r = score(home, cohort, market_tier='saturated')
    assert r.raw_score == pytest.approx(50.0, abs=0.1)
    assert r.evidence['saturated_floor_penalty_applied'] is False


def test_engine_run_threads_market_tier_to_pricing_dim():
    """Issue #288: engine.run accepts market_tier and threads it into
    pricing_competitiveness. End-to-end guarantee that the saturated
    floor-leak path actually fires from the executor's entrypoint.
    """
    from api.services.scoring.engine import run as engine_run

    cohort = [_mk_menu([_mk_product(price_cents=5000)], dispensary_id=f'c{i}')
              for i in range(6)]
    home = _mk_menu([_mk_product(price_cents=4500)], dispensary_id='home')
    er_symmetric = engine_run(home, cohort)
    er_saturated = engine_run(home, cohort, market_tier='saturated')
    # The pricing dim's raw score should differ; the rest follow z-norm.
    pricing_sym = next(
        d for d in er_symmetric.dimensions if d.dimension == DIMENSION
    )
    pricing_sat = next(
        d for d in er_saturated.dimensions if d.dimension == DIMENSION
    )
    assert pricing_sat.raw_score < pricing_sym.raw_score
    assert pricing_sat.evidence['saturated_floor_penalty_applied'] is True
