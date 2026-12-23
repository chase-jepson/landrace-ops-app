"""Issue #299: vendor-concentrated chassis path.

Stores with 3+ critical (>=50%) per-category brand-share rows are
structurally single-vendor exposed. The chassis classifier used to call
them 'Lifestyle / balanced', telling the operator to optimise AOV when
the real risk is supply-chain fragility. The classifier now short-
circuits to a 'vendor_concentrated' chassis with explicit rationale
naming the worst three concentrations.

The follow-on 'undifferentiated' path replaces the old Lifestyle catch-
all when no archetype + no concentration pattern fires - operators hear
'strategic fork unresolved' not 'balanced shelf'.
"""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.positioning import (
    CHASSIS_UNDIFFERENTIATED,
    CHASSIS_VENDOR_CONCENTRATED,
    _critical_brand_concentrations,
    classify_positioning_chassis,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _product(
    *, idx: int, brand: str, category: str, price_cents: int = 4200,
) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'p{idx}',
        name=f'Bud {idx}',
        brand=brand,
        category=category,
        size='3.5g',
        price_cents=price_cents,
        thc_pct=22.0,
        description='Hybrid flower lab tested 22% THC',
        image_url='https://x.png',
        in_stock=True,
    )


def _concentrated_menu() -> NormalizedMenu:
    """Build a 130-SKU menu with three categories where one brand owns
    >=50% of each. flower=AnchorFlower 60% (12/20), vape=AnchorVape 60%
    (12/20), concentrate=AnchorConc 60% (12/20). Plus 70 SKUs across an
    edible/preroll long tail so the home_count clears the 25-SKU floor
    and the brand_count clears the premium-narrow trigger.
    """
    products: list[NormalizedProduct] = []
    idx = 0
    for _ in range(12):
        products.append(
            _product(idx=idx, brand='AnchorFlower', category='flower')
        )
        idx += 1
    for _ in range(8):
        products.append(
            _product(idx=idx, brand=f'OtherFlower{idx}', category='flower')
        )
        idx += 1
    for _ in range(12):
        products.append(
            _product(idx=idx, brand='AnchorVape', category='vape')
        )
        idx += 1
    for _ in range(8):
        products.append(
            _product(idx=idx, brand=f'OtherVape{idx}', category='vape')
        )
        idx += 1
    for _ in range(12):
        products.append(
            _product(idx=idx, brand='AnchorConc', category='concentrate')
        )
        idx += 1
    for _ in range(8):
        products.append(
            _product(idx=idx, brand=f'OtherConc{idx}', category='concentrate')
        )
        idx += 1
    for _ in range(35):
        products.append(
            _product(idx=idx, brand=f'EdibleBrand{idx}', category='edible')
        )
        idx += 1
    for _ in range(35):
        products.append(
            _product(idx=idx, brand=f'PrerollBrand{idx}', category='preroll')
        )
        idx += 1
    return NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def _cohort(n_stores: int = 4) -> list[NormalizedMenu]:
    """Diverse cohort so price/brand signals stay neutral."""
    menus: list[NormalizedMenu] = []
    for s in range(n_stores):
        products: list[NormalizedProduct] = []
        for i in range(110):
            cat = ('flower', 'vape', 'edible', 'concentrate', 'preroll')[i % 5]
            brand = f'CohortBrand{i % 35}'
            products.append(
                _product(idx=i, brand=brand, category=cat, price_cents=4200)
            )
        menus.append(
            NormalizedMenu(
                dispensary_id=f'c{s}',
                source='csv',
                read_at=datetime.now(timezone.utc),
                products=tuple(products),
            )
        )
    return menus


class TestCriticalBrandConcentrations:
    def test_returns_rows_above_critical_threshold(self) -> None:
        menu = _concentrated_menu()
        rows = _critical_brand_concentrations(menu)
        assert len(rows) >= 3
        # All rows must clear 50% share.
        for row in rows:
            assert row['share_pct'] >= 50.0
            assert row['category_sku_count'] >= 8
        # Sorted descending so the worst exposure leads.
        shares = [r['share_pct'] for r in rows]
        assert shares == sorted(shares, reverse=True)

    def test_skips_small_category_buckets(self) -> None:
        # A 4-SKU edible category with one brand owning all 4 is 100%
        # but doesn't count - below the 8-SKU floor.
        products = tuple(
            _product(idx=i, brand='AnchorEdible', category='edible')
            for i in range(4)
        )
        menu = NormalizedMenu(
            dispensary_id='home',
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=products,
        )
        assert _critical_brand_concentrations(menu) == []

    def test_handles_empty_menu(self) -> None:
        menu = NormalizedMenu(
            dispensary_id='home',
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=(),
        )
        assert _critical_brand_concentrations(menu) == []


class TestVendorConcentratedChassis:
    def test_three_critical_concentrations_force_vendor_concentrated(self) -> None:
        result = classify_positioning_chassis(
            _concentrated_menu(),
            cohort_menus=_cohort(),
            home_overall_score=60.0,
        )
        assert result['chassis'] == CHASSIS_VENDOR_CONCENTRATED
        assert 'vendor-concentrated' in result['rationale'].lower()
        # The rationale must name the worst concentrations explicitly.
        assert 'AnchorFlower' in result['rationale']
        assert 'AnchorVape' in result['rationale']
        assert 'AnchorConc' in result['rationale']
        # And the payload carries the top-3 rows for downstream cards.
        assert len(result['critical_concentrations']) == 3

    def test_critical_concentrations_payload_shape(self) -> None:
        result = classify_positioning_chassis(
            _concentrated_menu(),
            cohort_menus=_cohort(),
            home_overall_score=60.0,
        )
        for row in result['critical_concentrations']:
            assert {'category', 'brand', 'sku_count',
                    'category_sku_count', 'share_pct'} <= set(row.keys())

    def test_brand_house_still_wins_over_vendor_concentrated(self) -> None:
        """Issue #300 banner override must keep firing even when the
        store is also vendor-concentrated. A Example Banner banner store with
        Example Banner dominating flower/vape/concentrate is brand_house, not
        vendor_concentrated - the strategic frame is the banner."""
        result = classify_positioning_chassis(
            _concentrated_menu(),
            cohort_menus=_cohort(),
            home_overall_score=60.0,
            home_store_name='Example Banner Springfield',
        )
        assert result['chassis'] == 'brand_house'


class TestUndifferentiatedChassis:
    def test_no_archetype_no_concentration_returns_undifferentiated(self) -> None:
        """40 brands evenly distributed -> no concentration, no archetype.
        The shelf is drifting, not deliberately balanced."""
        home_brands = tuple(f'Brand{i}' for i in range(40))
        products: list[NormalizedProduct] = []
        for i in range(110):
            cat = ('flower', 'vape', 'edible')[i % 3]
            products.append(
                _product(idx=i, brand=home_brands[i % 40], category=cat)
            )
        home = NormalizedMenu(
            dispensary_id='home',
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(products),
        )
        result = classify_positioning_chassis(
            home,
            cohort_menus=_cohort(),
            home_overall_score=60.0,
        )
        assert result['chassis'] == CHASSIS_UNDIFFERENTIATED
        assert 'Strategic fork unresolved' in result['rationale']
        # Must reframe away from the 'balanced shelf' lens that #299 calls
        # out - the rationale should land on 'drifting', not 'balanced'.
        assert 'drifting' in result['rationale'].lower()
        # And the label must say 'drifting' too, not 'Lifestyle'.
        assert 'lifestyle' not in result['label'].lower()
