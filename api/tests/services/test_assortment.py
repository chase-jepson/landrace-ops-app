"""Unit tests for the G/B/B assortment coverage analyzer (issue #132)."""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.assortment import (
    MIN_BUCKET_SAMPLES,
    _classify,
    _kmeans_three,
    _normalize_unit_price,
    _parse_grams,
    _parse_mg,
    _parse_ml,
    _tier_bands,
    assortment_coverage,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _flower(price_cents: int, size: str = '3.5g', is_home: bool = False) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'p-{price_cents}-{size}',
        name='SKU',
        brand='B',
        category='flower',
        size=size,
        price_cents=price_cents,
        thc_pct=22.0,
        description='',
        image_url='',
        in_stock=True,
    )


def _capsule(price_cents: int, size: str = '100mg', is_home: bool = False) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'c-{price_cents}-{size}',
        name='Capsule',
        brand='B',
        category='capsule',
        size=size,
        price_cents=price_cents,
        thc_pct=10.0,
        description='',
        image_url='',
        in_stock=True,
    )


def _menu(products: list[NormalizedProduct]) -> NormalizedMenu:
    return NormalizedMenu(
        dispensary_id='d',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


class TestSizeParsers:
    def test_grams_parses_decimal_and_integer(self) -> None:
        assert _parse_grams('3.5g') == 3.5
        assert _parse_grams('1 g') == 1.0
        assert _parse_grams('1.0G') == 1.0

    def test_grams_parses_oz_fraction(self) -> None:
        # 1/8 oz = 28/8 = 3.5g
        assert _parse_grams('1/8 oz') == 3.5
        assert _parse_grams('1/4oz') == 7.0

    def test_grams_returns_none_for_no_match(self) -> None:
        assert _parse_grams('100mg') is None
        assert _parse_grams(None) is None

    def test_mg_extracts_milligrams(self) -> None:
        assert _parse_mg('100mg') == 100.0
        assert _parse_mg('500 mg THC') == 500.0
        assert _parse_mg('3.5g') is None

    def test_ml_extracts_milliliters(self) -> None:
        assert _parse_ml('30mL') == 30.0
        assert _parse_ml('100 ml') == 100.0


class TestNormalizeUnitPrice:
    def test_flower_returns_dollars_per_gram(self) -> None:
        # $35 / 3.5g = $10/g, expressed in cents/g
        p = _flower(3500, size='3.5g')
        assert _normalize_unit_price(p, 'flower') == 1000.0

    def test_edible_with_mg_returns_per_mg_thc(self) -> None:
        p = NormalizedProduct(
            id='e1', name='Gummy', brand='B', category='edible',
            size='100mg', price_cents=2000, thc_pct=None, description='',
            image_url='', in_stock=True,
        )
        # $20 / 100mg = $0.20/mg
        assert _normalize_unit_price(p, 'edible') == 20.0

    def test_missing_price_returns_none(self) -> None:
        p = _flower(0)
        assert _normalize_unit_price(p, 'flower') is None

    def test_flower_without_grams_returns_none(self) -> None:
        # Flower MUST have a parseable gram size; no fallback.
        p = _flower(3500, size='unknown')
        assert _normalize_unit_price(p, 'flower') is None

    def test_edible_without_mg_falls_back_to_raw(self) -> None:
        # Edibles fall back to raw price when mg can't be parsed.
        p = NormalizedProduct(
            id='e1', name='Cookie', brand='B', category='edible',
            size='1pk', price_cents=1500, thc_pct=None, description='',
            image_url='', in_stock=True,
        )
        assert _normalize_unit_price(p, 'edible') == 1500.0


class TestKmeansThree:
    def test_separated_clusters_recover_centroids(self) -> None:
        values = [10.0] * 5 + [50.0] * 5 + [100.0] * 5
        good, better, best = _kmeans_three(values)
        assert good == 10.0
        assert better == 50.0
        assert best == 100.0

    def test_single_value_returns_repeated_centroid(self) -> None:
        values = [10.0, 10.0, 10.0]
        good, better, best = _kmeans_three(values)
        assert good == better == best == 10.0


class TestTierBands:
    def test_below_min_sample_returns_none(self) -> None:
        values = [1.0] * (MIN_BUCKET_SAMPLES - 1)
        assert _tier_bands(values) is None

    def test_returns_threshold_pair_for_sufficient_sample(self) -> None:
        # 3 distinct clusters at unit prices 5, 10, 15. With 30 SKUs.
        values = [5.0] * 10 + [10.0] * 10 + [15.0] * 10
        bands = _tier_bands(values)
        assert bands is not None
        low, high = bands
        # Midpoint of 5/10 is 7.5, 10/15 is 12.5. IQR-winsorize on tight
        # clusters preserves them.
        assert 7.0 < low < 8.0
        assert 12.0 < high < 13.0


class TestClassify:
    def test_classify_assigns_tier_by_threshold(self) -> None:
        bands = (8.0, 12.0)
        assert _classify(5.0, bands) == 'good'
        assert _classify(10.0, bands) == 'better'
        assert _classify(20.0, bands) == 'best'
        # On-boundary values fall to the LOWER tier.
        assert _classify(8.0, bands) == 'good'
        assert _classify(12.0, bands) == 'better'


class TestAssortmentCoverage:
    def test_insufficient_sample_marks_row(self) -> None:
        home = _menu([_flower(3500, size='3.5g')])
        cohort = [_menu([_flower(4000, size='3.5g'), _flower(2500, size='1g')])]
        rows = assortment_coverage(home, cohort)
        flower_row = next(r for r in rows if r['category'] == 'flower')
        assert flower_row['sufficient_sample'] is False
        assert flower_row['thresholds'] is None

    def test_sufficient_sample_classifies_home_slots(self) -> None:
        # Build a cohort with 30 SKUs spread across 3 distinct unit prices.
        cohort_products = (
            [_flower(700, size='1g')] * 10  # $7/g — value tier
            + [_flower(1200, size='1g')] * 10  # $12/g — mid
            + [_flower(2000, size='1g')] * 10  # $20/g — premium
        )
        cohort = [_menu(cohort_products)]
        home_products = [
            _flower(700, size='1g', is_home=True),
            _flower(1200, size='1g', is_home=True),
            # Note: no $20/g entry, so home is missing the "best" tier.
        ]
        home = _menu(home_products)
        rows = assortment_coverage(home, cohort)
        flower_row = next(r for r in rows if r['category'] == 'flower')
        assert flower_row['sufficient_sample'] is True
        assert flower_row['home_counts']['good'] >= 1
        assert flower_row['home_counts']['better'] >= 1
        assert flower_row['home_counts']['best'] == 0
        assert flower_row['missing_tiers'] == ['best']

    def test_not_carried_class_is_context_not_three_tier_gap(self) -> None:
        # Home carries flower across all tiers but ZERO capsules. The cohort
        # carries plenty of capsules (>= MIN_BUCKET_SAMPLES so the band math
        # is stable). The capsule row must read as context ("you don't carry
        # this"), not as three actionable missing-tier gaps (issue #358).
        cohort_products = (
            [_flower(700, size='1g')] * 10
            + [_flower(1200, size='1g')] * 10
            + [_flower(2000, size='1g')] * 10
            + [_capsule(1000, size='100mg')] * 10
            + [_capsule(2000, size='100mg')] * 10
            + [_capsule(3000, size='100mg')] * 10
        )
        cohort = [_menu(cohort_products)]
        home = _menu([
            _flower(700, size='1g', is_home=True),
            _flower(1200, size='1g', is_home=True),
            _flower(2000, size='1g', is_home=True),
        ])
        rows = assortment_coverage(home, cohort)

        capsule_row = next(r for r in rows if r['category'] == 'capsule')
        # Sample is sufficient, so the bug is reachable (bands computed).
        assert capsule_row['sufficient_sample'] is True
        # Verdict marks it as context, not an actionable gap.
        assert capsule_row['verdict'] == 'not_carried'
        assert capsule_row['not_carried'] is True
        # The home carries nothing, so we do NOT emit three missing-tier gaps.
        assert capsule_row['missing_tiers'] == []
        assert capsule_row['home_counts'] == {'good': 0, 'better': 0, 'best': 0}

    def test_carried_category_is_not_marked_not_carried(self) -> None:
        # Regression guard: a category the home DOES carry (but misses a tier)
        # keeps its actionable missing_tiers and is not flagged not_carried.
        cohort_products = (
            [_flower(700, size='1g')] * 10
            + [_flower(1200, size='1g')] * 10
            + [_flower(2000, size='1g')] * 10
        )
        cohort = [_menu(cohort_products)]
        home = _menu([
            _flower(700, size='1g', is_home=True),
            _flower(1200, size='1g', is_home=True),
        ])
        rows = assortment_coverage(home, cohort)
        flower_row = next(r for r in rows if r['category'] == 'flower')
        assert flower_row['verdict'] == 'carried'
        assert flower_row['not_carried'] is False
        assert flower_row['missing_tiers'] == ['best']

    def test_unrecognized_category_excluded(self) -> None:
        odd = NormalizedProduct(
            id='x', name='Lighter', brand='', category='accessory',
            size='', price_cents=500, thc_pct=None, description='',
            image_url='', in_stock=True,
        )
        home = _menu([odd])
        cohort = [_menu([odd])]
        rows = assortment_coverage(home, cohort)
        assert all(r['category'] != 'accessory' for r in rows)
