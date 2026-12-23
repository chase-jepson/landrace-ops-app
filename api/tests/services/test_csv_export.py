"""Unit tests for the per-improvement CSV exporter (issue #130)."""
from __future__ import annotations

from api.services.scoring import csv_export


def _product(**overrides: object) -> dict:
    base = {
        'id': 'p1',
        'name': 'Test SKU',
        'brand': 'BrandCo',
        'category': 'flower',
        'size': '3.5g',
        'price_cents': 4500,
        'thc_pct': 22.4,
        'description_len': 120,
        'has_image': True,
    }
    base.update(overrides)
    return base


class TestGapKindForCard:
    def test_metadata_size_card_picks_size_kind(self) -> None:
        card = {
            'dimension': 'metadata_completeness',
            'title': 'Add product weights/sizes to 41 SKUs',
        }
        assert csv_export.gap_kind_for_card(card) == 'metadata_completeness:size'

    def test_metadata_brand_card_picks_brand_kind(self) -> None:
        card = {
            'dimension': 'metadata_completeness',
            'title': 'Fix brand attribution on 18 SKUs',
        }
        assert csv_export.gap_kind_for_card(card) == 'metadata_completeness:brand'

    def test_polish_dimension_picks_image_kind(self) -> None:
        card = {'dimension': 'polish_hygiene', 'title': 'Replace placeholder images'}
        assert csv_export.gap_kind_for_card(card) == 'polish_hygiene:image'

    def test_unknown_dimension_returns_none(self) -> None:
        assert csv_export.gap_kind_for_card({'dimension': 'breadth_depth'}) is None
        assert csv_export.gap_kind_for_card({}) is None
        assert csv_export.gap_kind_for_card(None) is None  # type: ignore[arg-type]


class TestFilterAffected:
    def test_missing_size_filters_blank_and_empty(self) -> None:
        products = [
            _product(id='a', size='3.5g'),
            _product(id='b', size=''),
            _product(id='c', size='   '),
            _product(id='d', size=None),
        ]
        result = csv_export.filter_affected(products, 'metadata_completeness:size')
        assert [p['id'] for p in result] == ['b', 'c', 'd']

    def test_missing_image_uses_has_image_flag(self) -> None:
        products = [
            _product(id='a', has_image=True),
            _product(id='b', has_image=False),
        ]
        result = csv_export.filter_affected(products, 'polish_hygiene:image')
        assert [p['id'] for p in result] == ['b']

    def test_short_description_threshold(self) -> None:
        products = [
            _product(id='a', description_len=120),
            _product(id='b', description_len=59),
            _product(id='c', description_len=0),
        ]
        result = csv_export.filter_affected(products, 'content_quality:description')
        assert [p['id'] for p in result] == ['b', 'c']

    def test_missing_thc_treats_zero_as_missing(self) -> None:
        # All flower SKUs (THC%-relevant category).
        products = [
            _product(id='a', thc_pct=22.4),
            _product(id='b', thc_pct=0),
            _product(id='c', thc_pct=None),
        ]
        result = csv_export.filter_affected(products, 'compliance_signals:thc')
        assert [p['id'] for p in result] == ['b', 'c']

    def test_missing_thc_excludes_topicals_and_accessories(self) -> None:
        """PR 2.6 (#158): topicals and accessories disclose neither
        THC% nor a per-serving mg dose - they should never show up in
        the disclosure CSV.

        Issue #293: edibles, beverages, tinctures DO owe a per-serving
        mg disclosure. SKUs that don't surface a mg dose in their name
        or description now appear alongside the flower / vape THC%
        misses so the CSV count matches the scoring denominator.
        """
        products = [
            # THC%-relevant misses
            _product(id='flower_missing', category='flower', thc_pct=None),
            _product(id='vape_missing', category='vape', thc_pct=None),
            # mg-dosed misses (no '#mg' in name or description)
            _product(
                id='edible_missing', category='edible',
                name='Mystery Gummy', description='no dose here',
                thc_pct=None,
            ),
            _product(
                id='beverage_missing', category='beverage',
                name='Citrus Drink', description='no dose here',
                thc_pct=None,
            ),
            _product(
                id='tincture_missing', category='tincture',
                name='Sleep Tincture', description='no dose here',
                thc_pct=None,
            ),
            # mg-dosed SKU that DOES surface a dose -> not a miss
            _product(
                id='edible_disclosed', category='edible',
                name='Sour Gummy 10mg', description='delicious',
                thc_pct=None,
            ),
            # Topicals / accessories never count
            _product(id='topical_missing', category='topical', thc_pct=None),
            _product(id='accessory_missing', category='accessory', thc_pct=None),
        ]
        result = csv_export.filter_affected(products, 'compliance_signals:thc')
        assert [p['id'] for p in result] == [
            'flower_missing',
            'vape_missing',
            'edible_missing',
            'beverage_missing',
            'tincture_missing',
        ]

    def test_unknown_gap_kind_returns_empty(self) -> None:
        assert csv_export.filter_affected([_product()], 'bogus:kind') == []


class TestRenderCsv:
    def test_csv_has_header_and_rows(self) -> None:
        products = [_product(id='a', size='', name='Test, comma')]
        out = csv_export.render_csv(products, gap_kind='metadata_completeness:size')
        text = out.decode('utf-8')
        # csv writer normalizes line terminator to \r\n; strip CR before split.
        lines = text.replace('\r', '').strip().split('\n')
        assert lines[0] == 'product_id,name,brand,category,size,price_cents,thc_pct,gap'
        # csv module quotes the comma'd name automatically
        assert '\"Test, comma\"' in lines[1]
        assert 'metadata_completeness:size' in lines[1]

    def test_empty_products_still_emits_header(self) -> None:
        out = csv_export.render_csv([], gap_kind='polish_hygiene:image')
        text = out.decode('utf-8').replace('\r', '')
        assert text.startswith(
            'product_id,name,brand,category,size,price_cents,thc_pct,gap'
        )
        # Only the header row (no body rows beyond the trailing newline).
        assert text.strip().count('\n') == 0

    def test_none_values_render_as_empty_cells(self) -> None:
        products = [_product(id='a', price_cents=None, thc_pct=None)]
        out = csv_export.render_csv(products, gap_kind='metadata_completeness:size')
        text = out.decode('utf-8').replace('\r', '')
        # Inline blanks for both numeric cells.
        assert ',,' in text.split('\n')[1]
