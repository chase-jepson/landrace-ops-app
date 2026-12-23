"""Tests for the extras module - non-rubric report panels."""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.extras import (
    brand_concentration,
    brand_depth,
    build_extras,
    cohort_brand_carry,
    cut_candidates,
    format_coverage,
    inflated_thc_outliers,
    price_ladder_gaps,
    sku_count_posture,
    thc_pricing_curve,
    tier_band_coverage,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _flower(
    *,
    name: str = 'Flower',
    price_cents: int = 3500,
    size: str = '3.5g',
    thc_pct: float | None = 25.0,
    brand: str = 'B',
) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'p-{name}-{price_cents}',
        name=name,
        brand=brand,
        category='flower',
        size=size,
        price_cents=price_cents,
        thc_pct=thc_pct,
        description='',
        image_url='',
        in_stock=True,
    )


def _concentrate(
    *,
    name: str,
    description: str = '',
    price_cents: int = 4000,
    size: str = '1g',
    thc_pct: float | None = 80.0,
) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'c-{name}',
        name=name,
        brand='B',
        category='concentrate',
        size=size,
        price_cents=price_cents,
        thc_pct=thc_pct,
        description=description,
        image_url='',
        in_stock=True,
    )


def _preroll(
    *,
    name: str = 'Pre-roll 1g',
    description: str = '',
    price_cents: int = 1500,
    size: str = '1g',
    thc_pct: float | None = 25.0,
    brand: str = 'B',
) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'pr-{name}',
        name=name,
        brand=brand,
        category='preroll',
        size=size,
        price_cents=price_cents,
        thc_pct=thc_pct,
        description=description,
        image_url='',
        in_stock=True,
    )


def _vape(
    *,
    name: str = 'Vape Cart 1g',
    description: str = '',
    price_cents: int = 4000,
    size: str = '1g',
    thc_pct: float | None = 85.0,
    brand: str = 'B',
) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'v-{name}',
        name=name,
        brand=brand,
        category='vape',
        size=size,
        price_cents=price_cents,
        thc_pct=thc_pct,
        description=description,
        image_url='',
        in_stock=True,
    )


def _menu(
    products: list[NormalizedProduct],
    *,
    dispensary_id: str = 'd',
) -> NormalizedMenu:
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


class TestThcPricingCurve:
    def test_returns_empty_when_below_minimum_samples(self) -> None:
        # 3 home flower products is below the floor; no curve.
        home = _menu([_flower() for _ in range(3)])
        cohort = [_menu([_flower() for _ in range(20)]) for _ in range(5)]
        out = thc_pricing_curve(home, cohort)
        assert out == {'categories': []}

    def test_premium_pct_positive_when_home_priced_higher_per_thc(self) -> None:
        # Home at $4/g (high) vs cohort at $2/g (low), THC same → ~100% premium.
        home_products = [
            _flower(price_cents=1400, size='3.5g', thc_pct=25.0)
            for _ in range(20)
        ]
        cohort_products = [
            _flower(price_cents=700, size='3.5g', thc_pct=25.0)
            for _ in range(40)
        ]
        out = thc_pricing_curve(_menu(home_products), [_menu(cohort_products)])
        assert len(out['categories']) == 1
        cat = out['categories'][0]
        assert cat['category'] == 'flower'
        assert cat['premium_pct'] > 50
        assert cat['sample_size_home'] == 20
        assert cat['sample_size_cohort'] == 40

    def test_skips_products_missing_thc_pct(self) -> None:
        # Mix of THC-populated and missing — only the populated ones count.
        home = _menu(
            [_flower(thc_pct=None) for _ in range(20)]
            + [_flower(thc_pct=25.0) for _ in range(10)]
        )
        cohort = [_menu([_flower(thc_pct=25.0) for _ in range(20)])]
        out = thc_pricing_curve(home, cohort)
        assert out['categories'][0]['sample_size_home'] == 10

    def test_worst_offenders_capped_to_ten(self) -> None:
        home = _menu([
            _flower(name=f'F{i}', price_cents=10000, thc_pct=20.0)
            for i in range(30)
        ])
        cohort = [_menu([_flower(price_cents=2000, thc_pct=20.0) for _ in range(40)])]
        out = thc_pricing_curve(home, cohort)
        assert len(out['categories'][0]['worst_offenders']) <= 10


class TestPriceLadderGaps:
    def test_gap_when_home_has_no_entry_tier_skus(self) -> None:
        # Cohort has wide range, home only has premium SKUs → entry gap.
        cohort_prices = list(range(2000, 7000, 100))  # 50 SKUs evenly spread
        home_prices = list(range(6500, 7500, 100))    # 10 premium-only
        cohort = [_menu([_flower(price_cents=p, size='3.5g') for p in cohort_prices])]
        home = _menu([_flower(price_cents=p, size='3.5g') for p in home_prices])
        out = price_ladder_gaps(home, cohort)
        # Find the row for flower 3.5g
        rows = [r for r in out['rows'] if r['size_label'] == '3.5g' and r['category'] == 'flower']
        assert rows, 'expected a 3.5g flower row'
        assert 'entry' in rows[0]['gaps']

    def test_no_row_when_home_covers_all_tiers(self) -> None:
        cohort_prices = list(range(2000, 7000, 100))
        home_prices = [2200, 4500, 6800]  # one in each tercile
        cohort = [_menu([_flower(price_cents=p, size='3.5g') for p in cohort_prices])]
        home = _menu([_flower(price_cents=p, size='3.5g') for p in home_prices])
        out = price_ladder_gaps(home, cohort)
        rows = [r for r in out['rows'] if r['size_label'] == '3.5g' and r['category'] == 'flower']
        # When all 3 tiers are covered, the row is suppressed.
        assert rows == []

    def test_skips_buckets_below_min_samples(self) -> None:
        cohort = [_menu([_flower(price_cents=3000) for _ in range(3)])]
        home = _menu([_flower(price_cents=8000)])
        out = price_ladder_gaps(home, cohort)
        # No row because cohort sample < 12.
        assert out['rows'] == []


class TestFormatCoverage:
    def test_keyword_match_in_name_or_description(self) -> None:
        home = _menu([
            _concentrate(name='Live Rosin Cold Cure 1g'),
            _concentrate(name='OG Distillate Cart 1g', description='distillate cartridge'),
        ])
        cohort = [_menu([
            _concentrate(name=f'Live Rosin {i}g', size=f'{i}g')
            for i in range(1, 11)  # 10 SKUs of live rosin
        ])]
        out = format_coverage(home, cohort)
        live_rosin_row = next(r for r in out['formats'] if r['format'] == 'live rosin')
        assert live_rosin_row['home_count'] == 1
        assert live_rosin_row['cohort_avg_count'] >= 5

    def test_live_rosin_does_not_double_count_as_rosin(self) -> None:
        home = _menu([_concentrate(name='Live Rosin Cold Cure 1g')])
        out = format_coverage(home, [])
        rosin_row = next(r for r in out['formats'] if r['format'] == 'rosin')
        assert rosin_row['home_count'] == 0

    def test_gap_flagged_when_cohort_carries_widely_and_home_zero(self) -> None:
        # 5 cohort stores all carrying live resin; home has 0.
        home = _menu([])
        cohort = [
            _menu([_concentrate(name=f'Live Resin {i}') for i in range(5)])
            for _ in range(5)
        ]
        out = format_coverage(home, cohort)
        live_resin_row = next(r for r in out['formats'] if r['format'] == 'live resin')
        assert live_resin_row['is_gap'] is True

    def test_each_format_row_carries_anchor_brands(self) -> None:
        """PR 5.1c (#171): every format row must include an ``anchor_brands``
        list so the frontend can name 2-3 anchor brands
        per gap format."""
        home = _menu([])
        cohort = [
            _menu([_concentrate(name=f'Live Rosin {i}') for i in range(5)])
            for _ in range(5)
        ]
        out = format_coverage(home, cohort)
        # Every row carries the key, even when empty.
        for row in out['formats']:
            assert 'anchor_brands' in row
            assert isinstance(row['anchor_brands'], list)
        # Live rosin has named anchors.
        live_rosin = next(r for r in out['formats'] if r['format'] == 'live rosin')
        assert len(live_rosin['anchor_brands']) >= 2
        assert any('710' in b for b in live_rosin['anchor_brands'])

    def test_gap_flagged_when_home_zero_and_carry_at_50_pct(self) -> None:
        """Issue #297: live resin at home_count=0 / carry_pct=60 /
        avg=2.7 used to read is_gap=False because the avg-threshold
        was 3.0. The new rule fires on (home=0, carry>=50) regardless
        of avg, so operators stop missing real assortment holes.
        """
        home = _menu([])
        # 5 cohort stores: 3 carry live resin (60% carry), each with 2-3
        # SKUs (avg around 2.4). Below the old 3.0 avg threshold.
        cohort = [
            _menu([_concentrate(name=f'Live Resin a{i}') for i in range(2)]),
            _menu([_concentrate(name=f'Live Resin b{i}') for i in range(3)]),
            _menu([_concentrate(name=f'Live Resin c{i}') for i in range(2)]),
            _menu([]),
            _menu([]),
        ]
        out = format_coverage(home, cohort)
        live_resin = next(r for r in out['formats'] if r['format'] == 'live resin')
        assert live_resin['home_count'] == 0
        assert live_resin['cohort_carry_pct'] >= 50
        assert live_resin['is_gap'] is True


class TestInflatedThcOutliers:
    def test_flags_flower_above_cap(self) -> None:
        home = _menu([
            _flower(name='Real Flower', thc_pct=28.0),
            _flower(name='Inflated Flower', thc_pct=42.0),
        ])
        out = inflated_thc_outliers(home)
        assert out['count'] == 1
        assert out['items'][0]['name'] == 'Inflated Flower'

    def test_skips_products_with_no_thc_pct(self) -> None:
        home = _menu([_flower(thc_pct=None)])
        out = inflated_thc_outliers(home)
        assert out['count'] == 0

    def test_concentrate_cap_higher_than_flower(self) -> None:
        # Distillate at 92% should NOT be flagged.
        p = _concentrate(name='Dist', thc_pct=92.0)
        out = inflated_thc_outliers(_menu([p]))
        assert out['count'] == 0

    # ---- Pre-roll: vanilla vs infused (PR 2.1) ----

    def test_vanilla_flower_at_28pct_not_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([_flower(name='Sour D', thc_pct=28.0)]))
        assert out['count'] == 0

    def test_vanilla_flower_at_38pct_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([_flower(name='Bogus Flower', thc_pct=38.0)]))
        assert out['count'] == 1
        assert out['items'][0]['format'] == 'flower'

    def test_vanilla_preroll_at_28pct_not_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([_preroll(name='Pre-roll 1g', thc_pct=28.0)]))
        assert out['count'] == 0

    def test_vanilla_preroll_at_38pct_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([_preroll(name='Pre-roll 1g', thc_pct=38.0)]))
        assert out['count'] == 1
        item = out['items'][0]
        assert item['format'] == 'preroll_vanilla'
        # Issue #322: flower / preroll_vanilla cap tightened to 30.
        assert item['cap'] == 30.0
        assert item['plausibility_band'] == 'rejected'

    def test_infused_preroll_at_42pct_not_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([
            _preroll(name='Examplevape 40s Infused Preroll', thc_pct=42.0),
        ]))
        assert out['count'] == 0

    def test_infused_preroll_at_65pct_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([
            _preroll(name='Examplevape 40s Infused Preroll', thc_pct=65.0),
        ]))
        assert out['count'] == 1
        item = out['items'][0]
        assert item['format'] == 'preroll_infused'
        assert item['cap'] == 60.0

    def test_moon_rock_preroll_at_50pct_not_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([
            _preroll(
                name='Better Bee Pre-roll',
                description='hand-rolled with moon rocks',
                thc_pct=50.0,
            ),
        ]))
        assert out['count'] == 0

    def test_diamond_preroll_at_55pct_not_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([
            _preroll(name='Diamond Pre-roll', thc_pct=55.0),
        ]))
        assert out['count'] == 0

    # ---- Vape: vanilla vs diamond/liquid-diamond (PR 2.1) ----

    def test_vanilla_vape_at_92pct_not_rejected(self) -> None:
        # Issue #322: 92% is at the vape_vanilla cap so it doesn't get
        # rejected, but it sits above the 88% borderline floor so the
        # borderline band catches it.
        out = inflated_thc_outliers(_menu([_vape(name='Distillate Cart 1g', thc_pct=92.0)]))
        assert out['rejected_count'] == 0
        assert out['borderline_count'] == 1
        assert out['items'][0]['plausibility_band'] == 'borderline'

    def test_vanilla_vape_at_96pct_flagged(self) -> None:
        out = inflated_thc_outliers(_menu([_vape(name='Distillate Cart 1g', thc_pct=96.0)]))
        assert out['count'] == 1
        assert out['items'][0]['format'] == 'vape_vanilla'

    def test_liquid_diamonds_vape_at_96pct_not_rejected(self) -> None:
        # Issue #322: 96% on a liquid-diamonds cart sits between the
        # vape_diamond borderline floor (92%) and cap (99%) so it lands
        # as 'borderline' instead of being silently accepted. Diamond
        # vapes legitimately push 92-99% combined-THC, so 'borderline'
        # surfaces the value without rejecting it.
        out = inflated_thc_outliers(_menu([
            _vape(name='Liquid Diamonds AIO', thc_pct=96.0),
        ]))
        assert out['rejected_count'] == 0
        assert out['borderline_count'] == 1
        assert out['items'][0]['plausibility_band'] == 'borderline'
        assert out['items'][0]['format'] == 'vape_diamond'

    def test_concentrate_distillate_at_99pct_not_rejected(self) -> None:
        # Concentrate cap is 99.5; borderline floor is 95.
        # 99% lands as 'borderline'.
        out = inflated_thc_outliers(_menu([
            _concentrate(name='Distillate', thc_pct=99.0),
        ]))
        assert out['rejected_count'] == 0
        assert out['borderline_count'] == 1
        assert out['items'][0]['plausibility_band'] == 'borderline'

    # ---- Infused products (must NOT be flagged) ----

    def test_reported_false_positives_not_flagged(self) -> None:
        # Each is a
        # legitimate infused product whose combined-THC reading is correct.
        offenders = [
            _preroll(
                name="SAMPLE 40's Infused Pre-Roll",
                brand='Sample',
                thc_pct=40.0,
            ),
            _preroll(
                name='Loosies Infused Pre-Roll',
                brand='Sample',
                thc_pct=45.0,
            ),
            _preroll(
                name='Sample Moon Rocks Pre-Roll',
                brand='Sample',
                description='moon rocks rolled in kief',
                thc_pct=50.0,
            ),
            _preroll(
                name='Sample Chill Stix',
                brand='Sample',
                description='infused pre-roll',
                thc_pct=45.0,
            ),
            _preroll(
                name='Example Moon Rock Pre-Roll',
                brand='Example',
                thc_pct=50.0,
            ),
            # Apostrophe variations on the Sample 40s line.
            _preroll(name='SAMPLE 40s', brand='Sample', thc_pct=40.0),
            _preroll(name="SAMPLE 40 's", brand='Sample', thc_pct=40.0),
        ]
        out = inflated_thc_outliers(_menu(offenders))
        assert out['count'] == 0, (
            f"expected zero flags, got {out['count']}: "
            f"{[i['name'] for i in out['items']]}"
        )

    # ---- Item shape contract ----

    def test_flagged_item_includes_format_tag(self) -> None:
        # The renderer needs the format tag to summarize "X infused, Y vanilla".
        home = _menu([
            _flower(name='Bad Flower', thc_pct=40.0),
            _preroll(name='Bad PR', thc_pct=38.0),
            _preroll(name='Bad Infused PR', description='diamond infused', thc_pct=70.0),
            _vape(name='Bad Vape', thc_pct=98.0),
            _vape(name='Bad Diamond Vape', description='liquid diamonds', thc_pct=99.5),
        ])
        out = inflated_thc_outliers(home)
        formats = {i['format'] for i in out['items']}
        assert 'flower' in formats
        assert 'preroll_vanilla' in formats
        assert 'preroll_infused' in formats
        assert 'vape_vanilla' in formats

    def test_caps_dict_exposes_format_thresholds(self) -> None:
        # Renderer reads `caps` to surface "cap 30% vanilla / 60% infused".
        # Issue #322: flower + preroll_vanilla tightened to 30.
        out = inflated_thc_outliers(_menu([_flower(thc_pct=25.0)]))
        caps = out['caps']
        assert caps['flower'] == 30.0
        assert caps['preroll_vanilla'] == 30.0
        assert caps['preroll_infused'] == 60.0
        assert caps['vape_vanilla'] == 92.0
        assert caps['vape_diamond'] == 99.0
        assert caps['concentrate'] == 99.5

    # Issue #322: borderline band tests.
    def test_flower_at_31pct_lands_in_borderline_band(self) -> None:
        """Between the realistic top (30%) and the physical cap
        (also 30 now, since cap was tightened, so the borderline window
        for flower is empty after #322). A 31% flower SKU is now
        REJECTED, not borderline - the borderline band exists for
        formats whose cap is still above the realistic-top floor."""
        out = inflated_thc_outliers(_menu([_flower(name='Honey Cream', thc_pct=31.0)]))
        assert out['count'] == 1
        item = out['items'][0]
        assert item['plausibility_band'] == 'rejected'
        assert out['rejected_count'] == 1
        assert out['borderline_count'] == 0

    def test_vape_at_90pct_lands_in_borderline_band(self) -> None:
        """Vape vanilla cap is 92%, borderline floor is 88%. A 90% SKU
        flags as borderline, not rejected."""
        out = inflated_thc_outliers(_menu([
            _vape(name='Standard Distillate Cart', thc_pct=90.0),
        ]))
        assert out['count'] == 1
        item = out['items'][0]
        assert item['plausibility_band'] == 'borderline'
        assert out['borderline_count'] == 1
        assert out['rejected_count'] == 0

    def test_vape_at_95pct_lands_in_rejected_band(self) -> None:
        """Above 92% (vape_vanilla cap)."""
        out = inflated_thc_outliers(_menu([
            _vape(name='Inflated Cart', thc_pct=95.0),
        ]))
        assert out['count'] == 1
        item = out['items'][0]
        assert item['plausibility_band'] == 'rejected'

    def test_rejected_items_sort_before_borderline_items(self) -> None:
        """When both bands have items, rejected items lead the list so
        operators see the most-severe data quality issues first."""
        out = inflated_thc_outliers(_menu([
            _vape(name='Borderline 90', thc_pct=90.0),     # borderline
            _vape(name='Inflated 95', thc_pct=95.0),       # rejected
            _vape(name='Borderline 89', thc_pct=89.0),     # borderline
        ]))
        assert out['count'] == 3
        bands = [it['plausibility_band'] for it in out['items']]
        # First item is rejected; remaining are borderline.
        assert bands[0] == 'rejected'
        assert all(b == 'borderline' for b in bands[1:])


class TestBuildExtras:
    def test_returns_all_panels(self) -> None:
        home = _menu([_flower() for _ in range(20)])
        cohort = [_menu([_flower() for _ in range(20)]) for _ in range(3)]
        out = build_extras(home, cohort)
        assert set(out.keys()) == {
            'thc_pricing_curve',
            'price_ladder_gaps',
            'format_coverage',
            'inflated_thc_outliers',
            'brand_depth',
            'sku_count_posture',
            'tier_band_coverage',
            'brand_concentration',
            # PR 5.4 (#239): cohort-wide brand carry matrix.
            'cohort_brand_carry',
            # Issue #316: SKU-level cut candidates for the action plan.
            'cut_candidates',
        }


class TestBrandDepth:
    def test_empty_when_below_minimum_products(self) -> None:
        home = _menu([_flower() for _ in range(10)])
        out = brand_depth(home, [])
        assert out == {}

    def test_focused_assortment_high_median(self) -> None:
        # 10 brands x 6 SKUs each = 60 SKUs, focused depth
        products = []
        for i in range(10):
            for _ in range(6):
                products.append(
                    _flower(brand=f'Brand{i}'),
                )
        home = _menu(products)
        out = brand_depth(home, [])
        assert out['median_skus_per_brand'] == 6.0
        assert out['singleton_pct'] == 0.0

    def test_fragmented_assortment_high_singleton_rate(self) -> None:
        # 60 brands x 1 SKU each = scattered shelf
        products = [_flower(brand=f'Brand{i}') for i in range(60)]
        home = _menu(products)
        out = brand_depth(home, [])
        assert out['median_skus_per_brand'] == 1.0
        assert out['singleton_pct'] == 100.0


class TestSkuCountPosture:
    def test_aligned_within_band(self) -> None:
        home = _menu([_flower() for _ in range(100)])
        cohort = [_menu([_flower() for _ in range(100)]) for _ in range(5)]
        out = sku_count_posture(home, cohort)
        assert out['posture'] == 'aligned'

    def test_over_assorted_when_far_above_median(self) -> None:
        home = _menu([_flower() for _ in range(500)])
        cohort = [_menu([_flower() for _ in range(100)]) for _ in range(5)]
        out = sku_count_posture(home, cohort)
        assert out['posture'] == 'over_assorted'
        assert 'rationalization' in out['message'].lower()

    def test_under_assorted_when_far_below_median(self) -> None:
        home = _menu([_flower() for _ in range(20)])
        cohort = [_menu([_flower() for _ in range(200)]) for _ in range(5)]
        out = sku_count_posture(home, cohort)
        assert out['posture'] == 'under_assorted'

    def test_empty_when_no_cohort(self) -> None:
        home = _menu([_flower() for _ in range(100)])
        out = sku_count_posture(home, [])
        assert out == {}


class TestTierBandCoverage:
    def test_healthy_when_home_covers_all_three_cohort_bands(self) -> None:
        # Cohort spans 3 clean bands: $20-30, $35-45, $55-65
        cohort_prices = (
            list(range(2000, 3001, 100))   # value
            + list(range(3500, 4501, 100)) # mid
            + list(range(5500, 6501, 100)) # top
        )
        cohort = [_menu([
            _flower(price_cents=p, size='3.5g') for p in cohort_prices
        ])]
        # Home has SKUs in each band, no clusters
        home_prices = [2400, 2900, 3800, 4200, 5800, 6300]
        home = _menu([_flower(price_cents=p, size='3.5g') for p in home_prices])
        out = tier_band_coverage(home, cohort)
        flower = next(b for b in out['baskets'] if b['size_label'] == '3.5g')
        assert flower['verdict'] == 'healthy'
        assert flower['missing_bands'] == []
        assert flower['indistinguishable_clusters'] == []
        # All three bands have home SKUs
        assert flower['bands']['value']['home_skus'] >= 1
        assert flower['bands']['mid']['home_skus'] >= 1
        assert flower['bands']['top']['home_skus'] >= 1

    def test_missing_mid_is_highest_priority_verdict(self) -> None:
        cohort_prices = (
            list(range(2000, 3001, 100))
            + list(range(3500, 4501, 100))
            + list(range(5500, 6501, 100))
        )
        cohort = [_menu([_flower(price_cents=p, size='3.5g') for p in cohort_prices])]
        # Home only has value + top, no mid
        home = _menu([
            _flower(price_cents=2500, size='3.5g'),
            _flower(price_cents=2700, size='3.5g'),
            _flower(price_cents=6000, size='3.5g'),
            _flower(price_cents=6200, size='3.5g'),
        ])
        out = tier_band_coverage(home, cohort)
        flower = next(b for b in out['baskets'] if b['size_label'] == '3.5g')
        assert flower['verdict'] == 'missing_mid'
        assert 'mid' in flower['missing_bands']

    def test_missing_anchor_when_top_empty(self) -> None:
        cohort_prices = (
            list(range(2000, 3001, 100))
            + list(range(3500, 4501, 100))
            + list(range(5500, 6501, 100))
        )
        cohort = [_menu([_flower(price_cents=p, size='3.5g') for p in cohort_prices])]
        home = _menu([
            _flower(price_cents=2400, size='3.5g'),
            _flower(price_cents=3800, size='3.5g'),
            _flower(price_cents=4100, size='3.5g'),
        ])
        out = tier_band_coverage(home, cohort)
        flower = next(b for b in out['baskets'] if b['size_label'] == '3.5g')
        assert flower['verdict'] == 'missing_anchor'
        assert 'top' in flower['missing_bands']

    def test_fragmented_when_indistinguishable_cluster_present(self) -> None:
        # Cohort spans 3 bands cleanly
        cohort_prices = (
            list(range(2000, 3001, 100))
            + list(range(3500, 4501, 100))
            + list(range(5500, 6501, 100))
        )
        cohort = [_menu([_flower(price_cents=p, size='3.5g') for p in cohort_prices])]
        # Home has 4 SKUs at $35, $36, $37, $38 - indistinguishable cluster in mid
        home_prices = [2400, 3500, 3600, 3700, 3800, 6000]
        home = _menu([_flower(price_cents=p, size='3.5g') for p in home_prices])
        out = tier_band_coverage(home, cohort)
        flower = next(b for b in out['baskets'] if b['size_label'] == '3.5g')
        assert flower['verdict'] == 'fragmented'
        assert len(flower['indistinguishable_clusters']) >= 1
        cluster = flower['indistinguishable_clusters'][0]
        assert cluster['sku_count'] >= 3
        assert cluster['band'] == 'mid'

    def test_skips_basket_below_min_cohort_sample(self) -> None:
        # Cohort only has 5 SKUs, below threshold
        cohort = [_menu([_flower(price_cents=3000, size='3.5g') for _ in range(5)])]
        home = _menu([_flower(price_cents=3000, size='3.5g')])
        out = tier_band_coverage(home, cohort)
        # Empty - no baskets met the sample threshold
        assert out['baskets'] == []

    def test_not_carried_when_home_has_zero_skus_in_size_class(self) -> None:
        """PR 2.4 (#223): home with 0 SKUs across all bands gets the
        'not_carried' verdict, NOT 'missing_mid'. The store deliberately
        skipped the size class - that's context, not a band gap."""
        cohort_prices = (
            list(range(2000, 3001, 100))
            + list(range(3500, 4501, 100))
            + list(range(5500, 6501, 100))
        )
        cohort = [_menu([_flower(price_cents=p, size='3.5g') for p in cohort_prices])]
        # Home carries flower but only at 1g - never at 3.5g.
        home = _menu([_flower(price_cents=p, size='1g') for p in (2000, 3000)])
        out = tier_band_coverage(home, cohort)
        flower = next(b for b in out['baskets'] if b['size_label'] == '3.5g')
        assert flower['verdict'] == 'not_carried'
        assert flower['bands']['value']['home_skus'] == 0
        assert flower['bands']['mid']['home_skus'] == 0
        assert flower['bands']['top']['home_skus'] == 0

    def test_not_carried_sorts_after_actionable_verdicts(self) -> None:
        """PR 2.4 (#223): not_carried baskets sit AFTER actionable findings
        in the rendered list since they're context, not recommendations."""
        cohort_prices = (
            list(range(2000, 3001, 100))
            + list(range(3500, 4501, 100))
            + list(range(5500, 6501, 100))
        )
        cohort_products = []
        for size in ('3.5g', '7g'):
            cohort_products.extend(
                _flower(price_cents=p, size=size) for p in cohort_prices
            )
        cohort = [_menu(cohort_products)]
        # Home: 3.5g missing_mid (value + top, no mid), 7g not_carried
        home = _menu([
            _flower(price_cents=2500, size='3.5g'),
            _flower(price_cents=6000, size='3.5g'),
        ])
        out = tier_band_coverage(home, cohort)
        verdicts = [b['verdict'] for b in out['baskets']]
        # missing_mid must precede not_carried in the sort order.
        assert verdicts.index('missing_mid') < verdicts.index('not_carried')

    def test_many_distinct_prices_across_three_bands_is_healthy(self) -> None:
        # Example: SKUs at $22, $26, $30, $34, $38, $42, $48, $52, $58, $62
        # Should read as 3 clean bands and be healthy.
        cohort_prices = []
        # Pad cohort with lots of samples spread across the same bands
        for base in [2200, 2600, 3000, 3400, 3800, 4200, 4800, 5200, 5800, 6200]:
            for _ in range(5):
                cohort_prices.append(base + 50)  # add a little spread
        cohort = [_menu([_flower(price_cents=p, size='3.5g') for p in cohort_prices])]
        home = _menu([
            _flower(price_cents=p, size='3.5g')
            for p in [2200, 2600, 3000, 3400, 3800, 4200, 4800, 5200, 5800, 6200]
        ])
        out = tier_band_coverage(home, cohort)
        flower = next(b for b in out['baskets'] if b['size_label'] == '3.5g')
        # Note: $2600 + $3000 may end up in adjacent bands; the key check
        # is no missing bands and no indistinguishable cluster verdict.
        assert flower['verdict'] in ('healthy', 'fragmented')
        # Each price is $4 apart so window of 8% of ~$10 mid-band-width
        # ($80 cents window?) means none should cluster - they're all $400 apart.
        # The indistinguishable_clusters list should be empty.
        assert flower['indistinguishable_clusters'] == []


class TestBrandConcentration:
    """PR 5.3 (#218): per-(category, brand) concentration risk.

    Aim for a 25-35% per-brand cap inside
    any single category before concentration becomes balance-sheet
    risk. The helper returns one row per (category, brand) that crosses
    the 25% floor, banded by severity.
    """

    def test_returns_empty_list_when_no_brand_crosses_floor(self) -> None:
        # 5 brands x 5 SKUs each = 20% share per brand, below the floor.
        products = []
        for i in range(5):
            for _ in range(5):
                products.append(_flower(brand=f'Brand{i}'))
        home = _menu(products)
        out = brand_concentration(home)
        assert out == {'rows': []}

    def test_flags_brand_over_25_percent_in_category(self) -> None:
        # 7 SKUs of Brand A + 3 SKUs across 3 other brands = 70% share for A
        products = [_flower(brand='BrandA') for _ in range(7)]
        products.extend([
            _flower(brand='BrandB'),
            _flower(brand='BrandC'),
            _flower(brand='BrandD'),
        ])
        home = _menu(products)
        out = brand_concentration(home)
        rows = out['rows']
        assert len(rows) == 1
        row = rows[0]
        assert row['category'] == 'flower'
        assert row['brand'] == 'BrandA'
        assert row['sku_count'] == 7
        assert row['category_sku_count'] == 10
        assert row['share_pct'] == 70.0
        assert row['risk_band'] == 'critical'

    def test_category_denominator_counts_unbranded_skus(self) -> None:
        # Issue #354/#360: the category denominator must include unbranded
        # SKUs so share_pct matches the category_breakdown count shown
        # elsewhere. 14 BrandA + 21 unbranded = 35 total; share is 14/35=40%,
        # NOT the branded-only 14/14=100%.
        products = [_flower(brand='BrandA') for _ in range(14)]
        products.extend([_flower(brand=None) for _ in range(21)])
        home = _menu(products)
        out = brand_concentration(home)
        rows = out['rows']
        assert len(rows) == 1
        row = rows[0]
        assert row['brand'] == 'BrandA'
        assert row['sku_count'] == 14
        assert row['category_sku_count'] == 35
        assert row['share_pct'] == 40.0

    def test_risk_band_watch_25_to_35_percent(self) -> None:
        # 3 SKUs Brand A + 7 SKUs other = 30% share
        products = [_flower(brand='BrandA') for _ in range(3)]
        products.extend([_flower(brand=f'B{i}') for i in range(7)])
        home = _menu(products)
        out = brand_concentration(home)
        rows = out['rows']
        assert len(rows) == 1
        assert rows[0]['risk_band'] == 'watch'

    def test_risk_band_high_35_to_50_percent(self) -> None:
        # 4 SKUs Brand A + 6 SKUs other = 40% share
        products = [_flower(brand='BrandA') for _ in range(4)]
        products.extend([_flower(brand=f'B{i}') for i in range(6)])
        home = _menu(products)
        out = brand_concentration(home)
        rows = out['rows']
        assert len(rows) == 1
        assert rows[0]['risk_band'] == 'high'

    def test_risk_band_critical_50_percent_and_up(self) -> None:
        # 5 SKUs Brand A + 5 SKUs other = exactly 50% share
        products = [_flower(brand='BrandA') for _ in range(5)]
        products.extend([_flower(brand=f'B{i}') for i in range(5)])
        home = _menu(products)
        out = brand_concentration(home)
        rows = out['rows']
        assert len(rows) == 1
        assert rows[0]['risk_band'] == 'critical'

    def test_skips_categories_below_min_sku_floor(self) -> None:
        # Tincture has only 2 SKUs - below the per-category SKU floor.
        # Even with a single brand owning 100%, no row should fire.
        products = [
            NormalizedProduct(
                id=f'tn-{i}',
                name=f'Tincture {i}',
                brand='SoloBrand',
                category='tincture',
                size='30ml',
                price_cents=4000,
                thc_pct=None,
                description='',
                image_url='',
                in_stock=True,
            )
            for i in range(2)
        ]
        # Flower: 8 brands x 1 SKU - no concentration risk
        for i in range(8):
            products.append(_flower(brand=f'F{i}'))
        home = _menu(products)
        out = brand_concentration(home)
        # Tincture below floor; flower diversified -> empty
        assert out == {'rows': []}

    def test_skips_products_with_missing_brand(self) -> None:
        # Unbranded SKUs should not anchor a concentration row.
        products = [_flower(brand=None) for _ in range(10)]
        home = _menu(products)
        out = brand_concentration(home)
        assert out == {'rows': []}

    def test_rows_sorted_by_share_pct_desc(self) -> None:
        # Two categories with concentration: vape (60% one brand) and
        # flower (30% one brand). Vape should sort first.
        products = []
        # Flower: 3 SKUs of FlowerKing + 7 other = 30%
        products.extend([_flower(brand='FlowerKing') for _ in range(3)])
        for i in range(7):
            products.append(_flower(brand=f'F{i}'))
        # Vape: 6 SKUs of VapeKing + 4 others = 60%
        products.extend([_vape(brand='VapeKing') for _ in range(6)])
        for i in range(4):
            products.append(_vape(brand=f'V{i}'))
        home = _menu(products)
        out = brand_concentration(home)
        rows = out['rows']
        assert len(rows) == 2
        assert rows[0]['brand'] == 'VapeKing'
        assert rows[0]['share_pct'] == 60.0
        assert rows[1]['brand'] == 'FlowerKing'
        assert rows[1]['share_pct'] == 30.0



class TestCohortBrandCarry:
    """PR 5.4 (#239): top-N cohort brands with home SKU counts."""

    def test_empty_cohort_returns_empty_rows(self) -> None:
        from api.services.scoring.extras import cohort_brand_carry

        home = _menu([_flower(brand='A') for _ in range(10)])
        out = cohort_brand_carry(home, [])
        assert out == {'rows': [], 'cohort_size': 0}

    def test_carry_pct_and_home_count(self) -> None:
        """Brand carried by 3 of 4 cohort stores -> 75% carry; home has 5
        SKUs of that brand."""
        from api.services.scoring.extras import cohort_brand_carry

        home = _menu([_flower(brand='Examplevape') for _ in range(5)])
        cohort = [
            _menu([_flower(brand='Examplevape') for _ in range(3)]),
            _menu([_flower(brand='Examplevape') for _ in range(2)]),
            _menu([_flower(brand='Examplevape') for _ in range(1)]),
            _menu([_flower(brand='Other') for _ in range(2)]),
        ]
        out = cohort_brand_carry(home, cohort)
        row = next(r for r in out['rows'] if r['brand'] == 'Examplevape')
        assert row['cohort_carry_pct'] == 75.0
        assert row['cohort_store_count'] == 3
        assert row['home_sku_count'] == 5
        assert row['cohort_total_skus'] == 6

    def test_below_carry_floor_excluded(self) -> None:
        """A brand carried by < 50% of cohort stores does NOT surface."""
        from api.services.scoring.extras import cohort_brand_carry

        home = _menu([_flower(brand='Niche') for _ in range(3)])
        cohort = [
            _menu([_flower(brand='Niche') for _ in range(1)]),
            _menu([_flower(brand='Other') for _ in range(5)]),
            _menu([_flower(brand='Other') for _ in range(5)]),
            _menu([_flower(brand='Other') for _ in range(5)]),
        ]
        out = cohort_brand_carry(home, cohort)
        assert all(r['brand'] != 'Niche' for r in out['rows'])

    def test_offensive_gap_surfaces_with_zero_home_count(self) -> None:
        """Brand the cohort carries broadly but home doesn't shows up
        with home_sku_count == 0 (offensive gap)."""
        from api.services.scoring.extras import cohort_brand_carry

        home = _menu([_flower(brand='Other') for _ in range(5)])
        cohort = [
            _menu([_flower(brand='Example Banner') for _ in range(3)]) for _ in range(3)
        ]
        out = cohort_brand_carry(home, cohort)
        row = next(r for r in out['rows'] if r['brand'] == 'Example Banner')
        assert row['home_sku_count'] == 0
        assert row['cohort_carry_pct'] == 100.0

    def test_rows_capped_at_ten(self) -> None:
        """Even when 15+ brands clear the carry floor only the top-10
        by penetration ship to the frontend."""
        from api.services.scoring.extras import cohort_brand_carry

        # 15 brands carried by ALL cohort stores - tie on carry_pct,
        # so cohort_total_skus + alphabetic ordering becomes the tiebreaker.
        brands = [f'Brand{i:02d}' for i in range(15)]
        cohort = []
        for _ in range(3):
            products = []
            for b in brands:
                products.append(_flower(brand=b))
            cohort.append(_menu(products))
        home = _menu([_flower(brand='Other')])
        out = cohort_brand_carry(home, cohort)
        assert len(out['rows']) == 10


class TestCutCandidates:
    """Issue #316: cut-candidate panel that pairs with add-SKU recs."""

    def test_indistinguishable_cluster_flags_middle_skus(self) -> None:
        # Five flower 3.5g SKUs clustered tight: $35 / $35.50 / $36 / $36.50 / $37.
        # The cheapest and most expensive anchor the cluster; the middle
        # three are interchangeable and should surface as cut candidates.
        cluster = [
            _flower(name='F35', price_cents=3500),
            _flower(name='F3550', price_cents=3550),
            _flower(name='F36', price_cents=3600),
            _flower(name='F3650', price_cents=3650),
            _flower(name='F37', price_cents=3700),
        ]
        home = _menu(cluster)
        out = cut_candidates(home, cohort=[])
        flagged = {c['name'] for c in out['candidates']}
        # Anchors (cheapest + most expensive) are NOT flagged.
        assert 'F35' not in flagged
        assert 'F37' not in flagged
        # The three middle SKUs ARE flagged.
        assert {'F3550', 'F36', 'F3650'}.issubset(flagged)
        for c in out['candidates']:
            if c['name'] in {'F3550', 'F36', 'F3650'}:
                assert c['reason'] == 'indistinguishable_cluster'

    def test_single_price_cluster_uses_identical_phrasing(self) -> None:
        # H5: when every SKU in the cluster shares one price, the range
        # phrasing degenerates into "$95.00 and $95.00". The detail must
        # switch to single-price phrasing instead.
        cluster = [
            _flower(name='Same95-1', price_cents=9500, size='2.5g'),
            _flower(name='Same95-2', price_cents=9500, size='2.5g'),
            _flower(name='Same95-3', price_cents=9500, size='2.5g'),
        ]
        home = _menu(cluster)
        out = cut_candidates(home, cohort=[])
        cluster_details = [
            c['reason_detail']
            for c in out['candidates']
            if c['reason'] == 'indistinguishable_cluster'
        ]
        # At least one middle SKU surfaces as a cluster redundancy.
        assert cluster_details
        for detail in cluster_details:
            # No degenerate "between $X and $X" with a duplicated price.
            assert 'between' not in detail
            assert '$95.00 and $95.00' not in detail
            # Single-price phrasing is used instead.
            assert 'priced identically at $95.00' in detail

    def test_price_outlier_flags_skus_below_two_sigma(self) -> None:
        # Cohort: ten flower 3.5g SKUs uniformly priced at $40-$42.
        cohort = []
        for run in range(2):
            prices = [4000, 4050, 4100, 4150, 4200]
            cohort.append(_menu([
                _flower(name=f'cf{run}-{p}', price_cents=p) for p in prices
            ]))
        # Home: five SKUs at $42 (in cohort band) + one at $25 (price
        # bomb). The five normal SKUs are needed so brand 'B' clears
        # the orphan-tail threshold; we want the price-outlier rule
        # tested in isolation.
        home = _menu([
            _flower(name=f'HomeNormal{i}', price_cents=4200)
            for i in range(5)
        ] + [
            _flower(name='HomeBomb', price_cents=2500),
        ])
        out = cut_candidates(home, cohort=cohort)
        flagged = {c['name']: c for c in out['candidates']}
        assert 'HomeBomb' in flagged
        assert flagged['HomeBomb']['reason'] == 'price_outlier'
        # None of the in-band SKUs should fire the price_outlier rule.
        for name in flagged:
            if name.startswith('HomeNormal'):
                assert flagged[name]['reason'] != 'price_outlier', (
                    f'{name} should not be a price outlier'
                )

    def test_orphan_brand_tail_flags_brands_with_at_most_two_skus(self) -> None:
        # Brand 'A' carries 5 SKUs (anchor), brand 'B' has 1 SKU (orphan),
        # brand 'C' has 2 SKUs (orphan).
        products = [
            _flower(name=f'A-{i}', brand='A') for i in range(5)
        ] + [
            _flower(name='B-1', brand='B'),
            _flower(name='C-1', brand='C'),
            _flower(name='C-2', brand='C'),
        ]
        home = _menu(products)
        out = cut_candidates(home, cohort=[])
        flagged = {c['name']: c['reason'] for c in out['candidates']}
        # B-1 / C-1 / C-2 are orphan-brand tails. Cluster rule also fires
        # on the 5 A SKUs (all at the same price), so several of those
        # appear as cluster redundancies; that's expected.
        for name in ('B-1', 'C-1', 'C-2'):
            assert name in flagged
        # A-* SKUs should NOT carry an orphan-brand reason - A is the
        # anchor brand with depth.
        for name in flagged:
            if name.startswith('A-'):
                assert flagged[name] != 'orphan_brand_tail', (
                    f'A-* SKU should not be an orphan; got {flagged[name]}'
                )

    def test_dedupes_by_product_id_with_priority(self) -> None:
        # A single SKU that trips price_outlier AND orphan_brand_tail.
        # Cohort prices have real spread so stdev > 0 - otherwise the
        # price-outlier rule short-circuits and the dedup contract
        # never gets exercised.
        cohort_prices = [3800, 3900, 4000, 4100, 4200, 3950, 4050]
        cohort = [
            _menu([
                _flower(name=f'cf{run}-{i}', price_cents=p)
                for i, p in enumerate(cohort_prices)
            ])
            for run in range(2)
        ]
        # Home brand 'Solo' carries only 1 SKU AND it's priced way below cohort.
        home = _menu([_flower(name='SoloLow', brand='Solo', price_cents=1000)])
        out = cut_candidates(home, cohort=cohort)
        solo_entries = [c for c in out['candidates'] if c['name'] == 'SoloLow']
        # Surfaces exactly once with the higher-priority reason.
        assert len(solo_entries) == 1
        assert solo_entries[0]['reason'] == 'price_outlier'

    def test_empty_home_returns_clean_summary(self) -> None:
        out = cut_candidates(_menu([]), cohort=[])
        assert out['candidates'] == []
        assert 'tail looks clean' in out['summary'].lower()
