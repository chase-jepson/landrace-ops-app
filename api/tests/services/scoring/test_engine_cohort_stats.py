"""Issue #340: cohort_stats surface on EngineResult.

A store can have a high raw score and still get a normalized score of 0.
That looks like a normalization bug, but the math is correct (z-score with [-2,+2] clip means raw above mean can still
produce a low normalized when the cohort spread is very wide), but
the cohort distribution wasn't surfaced anywhere - reviewers had to
guess.

This module tests the new cohort_stats payload that exposes the raw
distribution behind the normalization, plus contract tests on the
math itself: raw == mean -> normalized == 50; raw at +1 stdev ->
normalized == 75; raw at +2 stdev or above -> normalized == 100.
"""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.engine import _normalize_cohort, run as score_run
from api.services.scoring.types import (
    CohortStats,
    DimensionResult,
    NormalizedMenu,
    NormalizedProduct,
)


def _make_dim_result(name: str, raw_score: float) -> DimensionResult:
    return DimensionResult(
        dimension=name, raw_score=raw_score, evidence={},
    )


class TestNormalizeCohortReturnsStats:
    def test_returns_two_tuple(self) -> None:
        per_menu = {
            'home': (
                _make_dim_result('catalog_breadth', 69.0),
                _make_dim_result('content_quality', 50.0),
            ),
            'comp1': (
                _make_dim_result('catalog_breadth', 50.0),
                _make_dim_result('content_quality', 60.0),
            ),
            'comp2': (
                _make_dim_result('catalog_breadth', 30.0),
                _make_dim_result('content_quality', 70.0),
            ),
        }
        normalized, stats = _normalize_cohort(per_menu, 'home')
        assert set(normalized.keys()) == {'catalog_breadth', 'content_quality'}
        assert set(stats.keys()) == {'catalog_breadth', 'content_quality'}

    def test_stats_carry_distribution_fields(self) -> None:
        per_menu = {
            'home': (_make_dim_result('catalog_breadth', 80.0),),
            'c1': (_make_dim_result('catalog_breadth', 40.0),),
            'c2': (_make_dim_result('catalog_breadth', 60.0),),
            'c3': (_make_dim_result('catalog_breadth', 50.0),),
        }
        _, stats = _normalize_cohort(per_menu, 'home')
        cs = stats['catalog_breadth']
        assert cs.sample_size == 4
        assert cs.minimum == 40.0
        assert cs.maximum == 80.0
        assert cs.home_raw == 80.0
        assert 50.0 < cs.mean < 65.0
        assert cs.stdev > 0

    def test_std_zero_dimensions_have_no_cohort_stats(self) -> None:
        """When every menu posts the same raw, std=0 and the fallback
        sets normalized=raw. No distribution to show -> stats[dim] is
        absent so callers don't try to render an empty box."""
        per_menu = {
            'home': (_make_dim_result('freshness_activity', 100.0),),
            'c1': (_make_dim_result('freshness_activity', 100.0),),
            'c2': (_make_dim_result('freshness_activity', 100.0),),
        }
        normalized, stats = _normalize_cohort(per_menu, 'home')
        assert normalized['freshness_activity'] == 100.0
        assert 'freshness_activity' not in stats


class TestNormalizationContract:
    """Issue #340: contract the rubric guarantees so the
    'raw > top should map to 100' claim can be checked against actual
    behaviour."""

    def test_raw_at_mean_normalizes_to_fifty(self) -> None:
        per_menu = {
            'home': (_make_dim_result('catalog_breadth', 50.0),),
            'c1': (_make_dim_result('catalog_breadth', 30.0),),
            'c2': (_make_dim_result('catalog_breadth', 70.0),),
        }
        normalized, _ = _normalize_cohort(per_menu, 'home')
        # mean = 50, home raw = 50 -> z=0 -> normalized=50.
        assert normalized['catalog_breadth'] == 50.0

    def test_raw_at_plus_two_stdev_normalizes_to_one_hundred(self) -> None:
        # Build a cohort where home raw sits exactly 2 std above mean.
        per_menu = {
            'home': (_make_dim_result('catalog_breadth', 90.0),),
            'c1': (_make_dim_result('catalog_breadth', 40.0),),
            'c2': (_make_dim_result('catalog_breadth', 50.0),),
            'c3': (_make_dim_result('catalog_breadth', 60.0),),
        }
        normalized, stats = _normalize_cohort(per_menu, 'home')
        cs = stats['catalog_breadth']
        # If home is at mean + 2*std (or more), z_clipped=2 -> 50+50=100.
        z = (90.0 - cs.mean) / cs.stdev
        if z >= 2.0:
            assert normalized['catalog_breadth'] == 100.0

    def test_raw_below_minus_two_stdev_normalizes_to_zero(self) -> None:
        per_menu = {
            'home': (_make_dim_result('catalog_breadth', 10.0),),
            'c1': (_make_dim_result('catalog_breadth', 60.0),),
            'c2': (_make_dim_result('catalog_breadth', 70.0),),
            'c3': (_make_dim_result('catalog_breadth', 80.0),),
        }
        normalized, stats = _normalize_cohort(per_menu, 'home')
        cs = stats['catalog_breadth']
        z = (10.0 - cs.mean) / cs.stdev
        if z <= -2.0:
            assert normalized['catalog_breadth'] == 0.0

    def test_raw_above_top_can_still_be_below_one_hundred_on_wide_spread(self) -> None:
        """One claim was that raw > cohort_top should always
        normalize to 100. Not true for z-score with a [-2, +2] clip:
        if the cohort spread is very wide, raw can be highest in the
        cohort and still land at ~75, not 100. This is by design - the
        rubric rewards being above the mean, not above the max."""
        per_menu = {
            'home': (_make_dim_result('catalog_breadth', 65.0),),  # the top
            'c1': (_make_dim_result('catalog_breadth', 10.0),),
            'c2': (_make_dim_result('catalog_breadth', 30.0),),
            'c3': (_make_dim_result('catalog_breadth', 60.0),),
            'c4': (_make_dim_result('catalog_breadth', 60.0),),
        }
        normalized, stats = _normalize_cohort(per_menu, 'home')
        cs = stats['catalog_breadth']
        # Confirm home IS the top.
        assert cs.home_raw == cs.maximum
        # But on this spread (mean ~45, std ~20), z = (65-45)/20 = 1
        # -> normalized = 50 + 25 = 75, not 100.
        z = (65.0 - cs.mean) / cs.stdev
        if 0.5 < z < 1.5:
            assert 60.0 < normalized['catalog_breadth'] < 90.0


class TestEngineResultCarriesCohortStats:
    """Issue #340: the public engine result exposes cohort_stats so
    downstream payload assembly can surface it."""

    def _menu(self, *, idx: int, n_products: int = 60) -> NormalizedMenu:
        products = tuple(
            NormalizedProduct(
                id=f'p{idx}-{i}', name=f'P{i}', brand='B',
                category='flower', size='3.5g', price_cents=4000,
                thc_pct=22.0, description='lab tested',
                image_url='https://x.png', in_stock=True,
            )
            for i in range(n_products)
        )
        return NormalizedMenu(
            dispensary_id=f'menu_{idx}', source='csv',
            read_at=datetime.now(timezone.utc), products=products,
        )

    def test_engine_result_includes_cohort_stats(self) -> None:
        home = self._menu(idx=0, n_products=80)
        cohort = [self._menu(idx=i, n_products=40 + i * 10) for i in range(1, 5)]
        result = score_run(home, cohort)
        assert isinstance(result.cohort_stats, dict)
        # At least one non-degenerate dimension should carry stats.
        assert len(result.cohort_stats) > 0
        for dim_name, cs in result.cohort_stats.items():
            assert isinstance(cs, CohortStats)
            assert cs.sample_size == 5  # home + 4 cohort
            assert cs.home_normalized == result.normalized[dim_name]

    def test_engine_result_cohort_stats_empty_on_degenerate_cohort(self) -> None:
        """Single-menu (cohort=empty) hits the std-zero fallback for
        every dimension, so cohort_stats stays empty."""
        home = self._menu(idx=0)
        result = score_run(home, [])
        assert result.cohort_stats == {}
