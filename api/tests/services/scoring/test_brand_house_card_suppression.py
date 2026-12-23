"""Issue #328: brand-house chassis must suppress chassis-inverting cards.

A banner store runs the assortment that its banner sets. So these cards give
the wrong advice there, and must not appear:

- ``_brand_concentration_cards``: "Diversify" away from the banner's own brand
- ``_breadth_card``: "Stock {categories} to round out your catalog"

This module covers the gates that stop them.
"""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.improvements import (
    _brand_concentration_cards,
    _breadth_card,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _product(
    *, idx: int, brand: str, category: str, price_cents: int = 4200,
    size: str = '1g',
) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'p{idx}',
        name=f'SKU {idx}',
        brand=brand,
        category=category,
        size=size,
        price_cents=price_cents,
        thc_pct=22.0,
        description='Hybrid flower lab tested 22% THC',
        image_url='https://x.png',
        in_stock=True,
    )


def _menu_with_concentration() -> NormalizedMenu:
    """3 small categories (<20 SKUs each) with concentration. Used to
    exercise the #334 card-emission floor (cards should NOT fire on
    these categories) while the extras-panel rows still surface them.
    """
    products: list[NormalizedProduct] = []
    idx = 0
    # edible: 8 Sample Chews out of 12 = 67%
    for _ in range(8):
        products.append(_product(idx=idx, brand='Sample Chews', category='edible', size='100mg'))
        idx += 1
    for _ in range(4):
        products.append(_product(idx=idx, brand=f'OtherEdible{idx}', category='edible', size='100mg'))
        idx += 1
    # vape: 7 AnchorVape out of 11 = 64%
    for _ in range(7):
        products.append(_product(idx=idx, brand='AnchorVape', category='vape', size='0.5g'))
        idx += 1
    for _ in range(4):
        products.append(_product(idx=idx, brand=f'OtherVape{idx}', category='vape', size='0.5g'))
        idx += 1
    # flower: 6 AnchorFlower out of 10 = 60%
    for _ in range(6):
        products.append(_product(idx=idx, brand='AnchorFlower', category='flower', size='3.5g'))
        idx += 1
    for _ in range(4):
        products.append(_product(idx=idx, brand=f'OtherFlower{idx}', category='flower', size='3.5g'))
        idx += 1
    return NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def _menu_with_concentration_large() -> NormalizedMenu:
    """3 large categories (each >=20 SKUs) with concentration. Each
    category clears the #334 card-emission floor so the brand-house
    suppression test exercises the path that WOULD emit cards if
    brand_house weren't set."""
    products: list[NormalizedProduct] = []
    idx = 0
    # edible: 18 Sample Chews out of 25 = 72%
    for _ in range(18):
        products.append(_product(idx=idx, brand='Sample Chews', category='edible', size='100mg'))
        idx += 1
    for _ in range(7):
        products.append(_product(idx=idx, brand=f'OtherEdible{idx}', category='edible', size='100mg'))
        idx += 1
    # vape: 16 AnchorVape out of 23 = 70%
    for _ in range(16):
        products.append(_product(idx=idx, brand='AnchorVape', category='vape', size='0.5g'))
        idx += 1
    for _ in range(7):
        products.append(_product(idx=idx, brand=f'OtherVape{idx}', category='vape', size='0.5g'))
        idx += 1
    # flower: 14 AnchorFlower out of 21 = 67%
    for _ in range(14):
        products.append(_product(idx=idx, brand='AnchorFlower', category='flower', size='3.5g'))
        idx += 1
    for _ in range(7):
        products.append(_product(idx=idx, brand=f'OtherFlower{idx}', category='flower', size='3.5g'))
        idx += 1
    return NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


class TestBrandConcentrationCardsSuppressedOnBrandHouse:
    def test_no_chassis_emits_concentration_cards(self) -> None:
        # Fixture has all three categories at >=20 SKUs after #334's
        # floor bump - need a larger fixture for the unsuppressed path.
        menu = _menu_with_concentration_large()
        cards = _brand_concentration_cards(home_menu=menu)
        # All three categories have a critical concentration -> 3 cards.
        assert len(cards) == 3
        titles = [c['title'] for c in cards]
        assert any('Sample Chews' in t for t in titles)
        assert any('AnchorVape' in t for t in titles)
        assert any('AnchorFlower' in t for t in titles)

    def test_brand_house_chassis_suppresses_all_concentration_cards(self) -> None:
        """Issue #328: cards must NOT emit when chassis is brand_house.
        Concentration in banner categories IS the strategy; 'diversify'
        recs invert the banner contract. Uses the large fixture so the
        #334 SKU-count floor doesn't pre-filter the cards before #328
        gets a chance to suppress them."""
        cards = _brand_concentration_cards(
            home_menu=_menu_with_concentration_large(),
            positioning_chassis={
                'chassis': 'brand_house',
                'banner': 'Example Banner',
            },
        )
        assert cards == []

    def test_non_brand_house_chassis_still_emits(self) -> None:
        """Defensive: only brand_house suppresses. Lifestyle / premium /
        value / undifferentiated / vendor_concentrated all keep the
        cards firing on the large fixture."""
        for slug in ('lifestyle', 'premium', 'value_volume', 'medical',
                     'undifferentiated', 'vendor_concentrated'):
            cards = _brand_concentration_cards(
                home_menu=_menu_with_concentration_large(),
                positioning_chassis={'chassis': slug},
            )
            assert len(cards) == 3, f'{slug} chassis should not suppress'

    def test_missing_chassis_payload_emits_normally(self) -> None:
        """None or empty chassis is the legacy / no-data path - keep
        emitting so older callers don't change behavior."""
        for payload in (None, {}):
            cards = _brand_concentration_cards(
                home_menu=_menu_with_concentration_large(),
                positioning_chassis=payload,
            )
            assert len(cards) == 3


class TestBrandConcentrationCardSkuFloor:
    """Issue #334: card-emission requires >=20 SKUs/category. Cards on
    smaller categories produce statistical noise (one supplier shifting
    by 1-2 SKUs flips the band)."""

    def test_small_category_concentrations_do_not_emit_cards(self) -> None:
        # All 3 categories on the small fixture are <20 SKUs.
        cards = _brand_concentration_cards(home_menu=_menu_with_concentration())
        assert cards == []

    def test_large_category_concentrations_still_emit_cards(self) -> None:
        # Large fixture has all 3 categories >=21 SKUs - all should emit.
        cards = _brand_concentration_cards(home_menu=_menu_with_concentration_large())
        assert len(cards) == 3

    def test_extras_panel_still_surfaces_small_categories(self) -> None:
        """Issue #334: the SKU floor only applies to the action card.
        The extras panel keeps the 5-SKU floor so transparency rows for
        small categories still surface."""
        from api.services.scoring.extras import brand_concentration

        rows = brand_concentration(_menu_with_concentration()).get('rows') or []
        # Small-fixture categories DO appear in extras transparency.
        assert any(r['category'] == 'edible' for r in rows)
        assert any(r['category'] == 'vape' for r in rows)
        assert any(r['category'] == 'flower' for r in rows)


class TestBreadthCardBrandHouseReframe:
    def _make_cohort_with_categories(
        self, *, n_stores: int = 4,
    ) -> list[NormalizedMenu]:
        """Cohort where every store carries beverage, capsule, topical -
        sized so the home (200 SKUs) isn't read as over-assorted (Gate
        1 trips at home >= 1.5x cohort median)."""
        menus: list[NormalizedMenu] = []
        for s in range(n_stores):
            products: list[NormalizedProduct] = []
            idx = 0
            for cat in ('flower', 'vape', 'edible', 'preroll',
                        'concentrate', 'beverage', 'capsule', 'topical'):
                for _ in range(30):
                    products.append(
                        _product(idx=idx, brand=f'CB{idx % 25}', category=cat)
                    )
                    idx += 1
            menus.append(
                NormalizedMenu(
                    dispensary_id=f'c{s}',
                    source='csv',
                    read_at=datetime.now(timezone.utc),
                    products=tuple(products),
                )
            )
        return menus

    def _make_brand_house_home(self) -> NormalizedMenu:
        """A wide brand-house home missing the cohort categories. Brand
        pool >=35 distinct brands so the suppression-gate doesn't read
        the home as narrow-and-deep before our chassis gate fires."""
        products: list[NormalizedProduct] = []
        idx = 0
        for cat in ('flower', 'vape', 'edible', 'preroll', 'concentrate'):
            for _ in range(40):
                products.append(
                    _product(idx=idx, brand=f'HB{idx % 35}', category=cat)
                )
                idx += 1
        return NormalizedMenu(
            dispensary_id='home',
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(products),
        )

    def test_brand_house_reframes_missing_categories_as_banner_question(
        self,
    ) -> None:
        """Issue #328: instead of 'Stock beverage, capsule, topical' the
        card must reframe as 'Confirm Example Banner banner roster for ...'
        so the operator surfaces the gap with their banner rep, not
        unilaterally."""
        from api.tests.test_scoring_dims.test_improvements import (
            _breadth_card_from,
        )

        home = self._make_brand_house_home()
        cohort = self._make_cohort_with_categories()
        card = _breadth_card_from(
            home, cohort,
            positioning_chassis={
                'chassis': 'brand_house', 'banner': 'Example Banner',
            },
        )
        assert card is not None
        assert 'Example Banner' in card['title']
        assert 'Confirm' in card['title']
        # The chassis-aware copy must NOT say 'Stock ...' (the original
        # directive copy that contradicts the banner strategy).
        assert not card['title'].startswith('Stock ')
        # Action body must point at the banner-relationship lever, not
        # at independently stocking the missing categories.
        assert 'banner rep' in card['action'].lower() or 'banner' in card['action'].lower()

    def test_non_brand_house_keeps_original_stock_copy(self) -> None:
        """Lifestyle / undifferentiated / premium etc. retain the
        legacy 'Stock {missing}' directive copy."""
        from api.tests.test_scoring_dims.test_improvements import (
            _breadth_card_from,
        )

        home = self._make_brand_house_home()
        cohort = self._make_cohort_with_categories()
        card = _breadth_card_from(
            home, cohort,
            positioning_chassis={'chassis': 'lifestyle'},
        )
        assert card is not None
        # Legacy directive copy fires - 'Stock <cats> to round out ...'
        assert card['title'].startswith('Stock ')
        assert 'banner' not in card['title'].lower()
