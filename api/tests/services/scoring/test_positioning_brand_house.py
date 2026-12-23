"""Issue #300: brand-house chain detection on the positioning chassis.

Example Banner Springfield and similar banner stores were landing on 'Lifestyle,
no chassis lock-in' and getting told to expand assortment toward
cohort breadth - the inverse of the actual strategy. The
classify_positioning_chassis function now short-circuits to a
'brand_house' chassis whenever the home dispensary name matches a
registered banner.

Issue #320: the merchandising card body must swap the cohort-majority
brand-pickup rec for a banner-aware 'deepen banner depth' rec when
the chassis came back as brand_house.
"""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.positioning import (
    CHASSIS_BRAND_HOUSE,
    _detect_brand_house,
    classify_positioning_chassis,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _mk_menu(*, n_products: int = 50) -> NormalizedMenu:
    products = tuple(
        NormalizedProduct(
            id=f'p{i}', name=f'Bud {i}', brand='Example Banner',
            category='flower', size='3.5g', price_cents=4500,
            thc_pct=22.0, description='Hybrid flower',
            image_url='https://x.png', in_stock=True,
        )
        for i in range(n_products)
    )
    return NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=products,
    )


class TestDetectBrandHouse:
    def test_matches_banner_with_city(self) -> None:
        assert _detect_brand_house('Example Banner Springfield') == 'Example Banner'

    def test_matches_examplevape_case_insensitive(self) -> None:
        assert _detect_brand_house('EXAMPLEVAPE - Riverton') == 'Examplevape'

    def test_matches_second_banner(self) -> None:
        assert _detect_brand_house('Sample Banner Lakeside') == 'Sample Banner'

    def test_skips_unbranded_name(self) -> None:
        assert _detect_brand_house('Unrelated Store') is None

    def test_handles_none_input(self) -> None:
        assert _detect_brand_house(None) is None
        assert _detect_brand_house('') is None


class TestClassifyBrandHouseChassis:
    def test_branded_chain_forces_brand_house_chassis(self) -> None:
        result = classify_positioning_chassis(
            _mk_menu(),
            cohort_menus=[],
            home_overall_score=60.0,
            home_store_name='Example Banner Springfield',
        )
        assert result['chassis'] == CHASSIS_BRAND_HOUSE
        assert result['banner'] == 'Example Banner'
        assert 'banner' in result['rationale'].lower()
        assert any('banner' in m.lower() for m in result['defensive_moats'])

    def test_banner_override_skips_tiny_sample_default(self) -> None:
        # A 10-SKU Example Banner store is still an Example Banner store strategically.
        # The brand-house override must fire BEFORE the tiny-sample
        # Lifestyle short-circuit.
        result = classify_positioning_chassis(
            _mk_menu(n_products=10),
            cohort_menus=[],
            home_overall_score=60.0,
            home_store_name='Example Banner Springfield',
        )
        assert result['chassis'] == CHASSIS_BRAND_HOUSE

    def test_unbranded_store_falls_through(self) -> None:
        # No banner match -> chassis classifier runs normally.
        result = classify_positioning_chassis(
            _mk_menu(),
            cohort_menus=[],
            home_overall_score=60.0,
            home_store_name='Unrelated Store',
        )
        assert result['chassis'] != CHASSIS_BRAND_HOUSE


class TestMerchandisingCardBrandHouseGate:
    def test_merchandising_card_swaps_to_banner_depth_when_brand_house(
        self,
    ) -> None:
        """Issue #320: when chassis is brand_house, the merchandising
        card must not recommend cohort-majority brand pickup. It should
        switch to a banner-depth rec naming the banner.
        """
        from api.services.scoring.engine import run as score_run
        from api.services.scoring.improvements import _merchandising_card

        cohort_pool = tuple(f'CohortHero{i}' for i in range(4)) + tuple(
            f'CohortFiller{i}' for i in range(26)
        )
        cohort = [
            NormalizedMenu(
                dispensary_id=f'c{i}', source='csv',
                read_at=datetime.now(timezone.utc),
                products=tuple(
                    NormalizedProduct(
                        id=f'c{i}-{j}', name=f'Bud {j}',
                        brand=cohort_pool[j % len(cohort_pool)],
                        category='flower', size='3.5g', price_cents=4500,
                        thc_pct=22.0,
                        description='Hybrid flower lab tested',
                        image_url='https://x.png', in_stock=True,
                    )
                    for j in range(120)
                ),
            )
            for i in range(5)
        ]
        indie_pool = tuple(f'Indie{i}' for i in range(30))
        home_products = tuple(
            NormalizedProduct(
                id=f'h{i}', name=f'Bud {i}',
                brand=indie_pool[i % len(indie_pool)],
                category='flower', size='3.5g', price_cents=4500,
                thc_pct=22.0, description='Hybrid flower lab tested',
                image_url='https://x.png', in_stock=True,
            )
            for i in range(150)
        )
        home = NormalizedMenu(
            dispensary_id='home', source='csv',
            read_at=datetime.now(timezone.utc),
            products=home_products,
        )
        er = score_run(home, cohort)
        common_kwargs = {
            'home_menu': home,
            'cohort_menus': cohort,
            'home_dim_normalized': dict(er.normalized),
            'cohort_dim_scores': {},
            'target_dim_lookup': {d.dimension: d for d in er.dimensions},
        }
        banner_card = _merchandising_card(
            positioning_chassis={
                'chassis': 'brand_house', 'banner': 'Example Banner',
            },
            **common_kwargs,
        )
        assert banner_card is not None
        assert 'Example Banner' in banner_card['title']
        assert 'banner' in banner_card['observation'].lower()
        # Generic cohort-majority phrasing must NOT appear.
        assert 'cohort-majority' not in banner_card['title'].lower()
        # No-chassis baseline: legacy behaviour still produces the
        # 'Surface 5 cohort-majority brands' rec, proving the gate is
        # the only thing flipping behaviour.
        baseline = _merchandising_card(**common_kwargs)
        assert baseline is not None
        assert 'Example Banner' not in (baseline.get('title') or '')
