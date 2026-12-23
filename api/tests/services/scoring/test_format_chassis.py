"""Issue #317: format-chassis classifier and chassis-output integration.

The positioning chassis labels stores premium / value / medical /
lifestyle but never tags the FORMAT chassis (flower-led, vape-led,
etc.). Format chassis is the assortment-planning lens that
teaches; without it every category-breadth recommendation reads as
generic. This module ships the format chassis as a sub-block on the
positioning_chassis payload so the FE renders both lenses together.
"""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.positioning import (
    classify_format_chassis,
    classify_positioning_chassis,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _product(
    *, idx: int, category: str, brand: str = 'Anchor',
    price_cents: int = 4200,
) -> NormalizedProduct:
    return NormalizedProduct(
        id=f'p{idx}',
        name=f'Bud {idx}',
        brand=brand,
        category=category,
        size='3.5g',
        price_cents=price_cents,
        thc_pct=22.0,
        description='Hybrid flower lab tested',
        image_url='https://x.png',
        in_stock=True,
    )


def _menu_with_categories(
    *, category_counts: dict[str, int],
) -> NormalizedMenu:
    products: list[NormalizedProduct] = []
    idx = 0
    for cat, n in category_counts.items():
        for _ in range(n):
            products.append(_product(idx=idx, category=cat, brand=f'B{idx % 30}'))
            idx += 1
    return NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


class TestClassifyFormatChassis:
    def test_flower_led_when_flower_share_above_45(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 50, 'vape': 20, 'edible': 20, 'concentrate': 10,
        })
        result = classify_format_chassis(menu)
        assert result['chassis'] == 'flower_led'
        assert result['label'] == 'Flower-led'
        assert result['leading_category'] == 'flower'
        assert result['leading_share_pct'] == 50.0

    def test_vape_led_when_vape_share_above_35(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 25, 'vape': 40, 'edible': 20, 'concentrate': 15,
        })
        result = classify_format_chassis(menu)
        assert result['chassis'] == 'vape_led'

    def test_edible_led_when_edible_share_above_30(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 25, 'vape': 20, 'edible': 35, 'concentrate': 20,
        })
        result = classify_format_chassis(menu)
        assert result['chassis'] == 'edible_led'

    def test_concentrate_led_when_concentrate_share_above_25(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 25, 'vape': 20, 'edible': 25, 'concentrate': 30,
        })
        result = classify_format_chassis(menu)
        assert result['chassis'] == 'concentrate_led'

    def test_balanced_when_no_category_clears_gate(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 40, 'vape': 30, 'edible': 20, 'concentrate': 10,
        })
        # flower 40% < 45 gate, vape 30% < 35 gate, edible 20% < 30 gate,
        # concentrate 10% < 25 gate -> balanced.
        result = classify_format_chassis(menu)
        assert result['chassis'] == 'balanced'
        # Still records the leading category for context.
        assert result['leading_category'] == 'flower'
        assert result['leading_share_pct'] == 40.0

    def test_flower_priority_when_two_gates_trip(self) -> None:
        """When flower 50% AND vape 40% both clear their gates, the
        flower gate wins (operators plan against the dominant lever)."""
        menu = _menu_with_categories(category_counts={
            'flower': 50, 'vape': 40, 'edible': 10,
        })
        result = classify_format_chassis(menu)
        assert result['chassis'] == 'flower_led'

    def test_empty_menu_returns_balanced(self) -> None:
        menu = NormalizedMenu(
            dispensary_id='home',
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=(),
        )
        result = classify_format_chassis(menu)
        assert result['chassis'] == 'balanced'
        assert result['leading_category'] is None
        assert result['leading_share_pct'] == 0.0


class TestPositioningChassisCarriesFormatChassis:
    def test_brand_house_path_carries_format_chassis(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 50, 'vape': 20, 'edible': 20,
        })
        result = classify_positioning_chassis(
            menu,
            cohort_menus=[],
            home_overall_score=60.0,
            home_store_name='Example Banner Springfield',
        )
        assert 'format_chassis' in result
        assert result['format_chassis']['chassis'] == 'flower_led'

    def test_tiny_sample_path_carries_format_chassis(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 10, 'edible': 5,
        })
        result = classify_positioning_chassis(
            menu,
            cohort_menus=[],
            home_overall_score=50.0,
        )
        assert 'format_chassis' in result
        assert result['format_chassis']['chassis'] == 'flower_led'

    def test_normal_path_carries_format_chassis(self) -> None:
        menu = _menu_with_categories(category_counts={
            'flower': 60, 'vape': 30, 'edible': 30,
        })
        cohort = [
            _menu_with_categories(category_counts={
                'flower': 40, 'vape': 30, 'edible': 30,
            })
            for _ in range(3)
        ]
        result = classify_positioning_chassis(
            menu,
            cohort_menus=cohort,
            home_overall_score=60.0,
        )
        assert 'format_chassis' in result
        assert result['format_chassis']['chassis'] == 'flower_led'
        assert result['format_chassis']['label'] == 'Flower-led'
