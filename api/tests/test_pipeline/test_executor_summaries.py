"""Tests for executor summary helpers added in #50/#51 follow-on work.

Covers _category_breakdown / _top_brands / _home_summary / _cohort_summary —
the data shapes the FE relies on for the per-category, brands, and summary
tabs of the paid report.
"""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.pipeline.executor import (
    _category_breakdown,
    _cohort_summary,
    _home_summary,
    _top_brands,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _menu(*, products: list[NormalizedProduct]) -> NormalizedMenu:
    return NormalizedMenu(
        dispensary_id='m',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def _p(
    name: str,
    category: str = 'flower',
    price_cents: int | None = 3500,
    thc_pct: float | None = 22.0,
    brand: str | None = 'Examplevape',
    size: str | None = '3.5g',
    description: str | None = 'desc',
    image_url: str | None = 'https://x.png',
    in_stock: bool | None = True,
) -> NormalizedProduct:
    return NormalizedProduct(
        id=name,
        name=name,
        brand=brand,
        category=category,
        size=size,
        price_cents=price_cents,
        thc_pct=thc_pct,
        description=description,
        image_url=image_url,
        in_stock=in_stock,
    )


def test_category_breakdown_groups_by_category():
    menu = _menu(products=[
        _p('a', 'flower', price_cents=3500),
        _p('b', 'flower', price_cents=4000),
        _p('c', 'edible', price_cents=2500),
    ])
    bd = _category_breakdown(menu)
    assert bd['flower']['count'] == 2
    assert bd['edible']['count'] == 1
    assert bd['flower']['avg_price_cents'] == 3750


def test_category_breakdown_handles_missing_fields():
    menu = _menu(products=[
        _p('a', 'flower', price_cents=None, image_url=None, size=None),
    ])
    bd = _category_breakdown(menu)
    assert bd['flower']['avg_price_cents'] is None
    assert bd['flower']['image_coverage_pct'] == 0
    assert bd['flower']['size_coverage_pct'] == 0


# PR 5.2 (#176): dose_unit flag so the FE can suppress THC% rendering on
# mg-based categories. The compliance dimension's THC%-relevance set is
# the single source of truth - executor mirrors it so we never disagree
# with what the scorer treats as a real disclosure gap.
def test_category_breakdown_flags_dose_unit_pct_for_flower():
    menu = _menu(products=[_p('a', 'flower', thc_pct=22.5)])
    bd = _category_breakdown(menu)
    assert bd['flower']['dose_unit'] == 'pct'


def test_category_breakdown_flags_dose_unit_mg_for_edibles():
    menu = _menu(products=[_p('a', 'edible', thc_pct=11.7)])
    bd = _category_breakdown(menu)
    assert bd['edible']['dose_unit'] == 'mg'


def test_category_breakdown_flags_dose_unit_mg_for_tincture():
    menu = _menu(products=[_p('a', 'tincture', thc_pct=None)])
    bd = _category_breakdown(menu)
    assert bd['tincture']['dose_unit'] == 'mg'


def test_category_breakdown_flags_dose_unit_pct_for_preroll_and_vape():
    menu = _menu(products=[
        _p('a', 'preroll', thc_pct=24.0),
        _p('b', 'vape', thc_pct=80.0),
        _p('c', 'concentrate', thc_pct=72.0),
    ])
    bd = _category_breakdown(menu)
    assert bd['preroll']['dose_unit'] == 'pct'
    assert bd['vape']['dose_unit'] == 'pct'
    assert bd['concentrate']['dose_unit'] == 'pct'


def test_top_brands_orders_by_count_desc():
    menu = _menu(products=[
        _p('a', brand='Example Banner'),
        _p('b', brand='Example Banner'),
        _p('c', brand='Example Banner'),
        _p('d', brand='Examplevape'),
        _p('e', brand='Sample Edibles'),
    ])
    tb = _top_brands(menu, n=2)
    assert [t['brand'] for t in tb] == ['Example Banner', 'Examplevape']
    assert tb[0]['count'] == 3


def test_top_brands_share_uses_full_category_denominator():
    """M6 (#355): top_category_share_pct must divide by ALL products in the
    category (matching category_breakdown[cat].count), not just the brand-
    attributed ones. An audit showed shares inflated ~2-3x
    because the denominator excluded unbranded SKUs.

    flower category: 25 branded (Examplevape) + 75 unbranded = 100 total.
    Examplevape share is 25 / 100 = 25.0%, NOT 25 / 25 = 100% (branded-only).
    """
    branded = [_p(f's{i}', 'flower', brand='Examplevape') for i in range(25)]
    unbranded = [_p(f'u{i}', 'flower', brand=None) for i in range(75)]
    menu = _menu(products=branded + unbranded)

    # Sanity: the category_breakdown denominator we must match.
    bd = _category_breakdown(menu)
    assert bd['flower']['count'] == 100

    tb = _top_brands(menu, n=5)
    examplevape = next(b for b in tb if b['brand'] == 'Examplevape')
    assert examplevape['top_category'] == 'flower'
    assert examplevape['top_category_sku_count'] == 25
    # Full denominator: 25 / 100 = 25.0%. Branded-only would read 100.0%.
    assert examplevape['top_category_share_pct'] == 25.0


def test_top_brands_ignores_missing_brand():
    menu = _menu(products=[
        _p('a', brand=None),
        _p('b', brand='Examplevape'),
    ])
    tb = _top_brands(menu)
    assert len(tb) == 1
    assert tb[0]['brand'] == 'Examplevape'


def test_home_summary_includes_breakdown_and_brands():
    menu = _menu(products=[
        _p('a', 'flower', brand='Example Banner'),
        _p('b', 'edible', brand='Sample Edibles'),
    ])
    hs = _home_summary(menu)
    assert hs['product_count'] == 2
    assert 'flower' in hs['category_breakdown']
    assert any(b['brand'] == 'Example Banner' for b in hs['top_brands'])


def test_cohort_summary_aggregates_across_menus():
    m1 = _menu(products=[_p(f'a{i}', 'flower', brand='Example Banner') for i in range(50)])
    m2 = _menu(products=[_p(f'b{i}', 'flower', brand='Sample Edibles') for i in range(100)])
    cs = _cohort_summary([m1, m2])
    assert cs['cohort_size'] == 2
    assert cs['avg_product_count'] == 75
    # L3 (#355): even-length cohort averages the two central counts.
    # sorted [50, 100] -> (50 + 100) / 2 = 75, not the upper-middle 100.
    assert cs['median_product_count'] == 75
    assert cs['max_product_count'] == 100
    assert cs['unique_brand_count'] == 2
    assert 'flower' in cs['category_avg']


def test_cohort_summary_empty_returns_zero_shape():
    cs = _cohort_summary([])
    assert cs['cohort_size'] == 0
    assert cs['avg_product_count'] == 0
    assert cs['unique_brand_count'] == 0
    assert cs['category_avg'] == {}


def test_cohort_summary_category_avg_carries_dose_unit():
    """PR 5.2 (#176): cohort_summary mirrors the dose_unit flag the home
    breakdown sets, so the FE has one source of truth for whether a
    category renders THC% or "n/a (mg)".
    """
    menu = _menu(products=[
        _p('a', 'flower', thc_pct=22.0),
        _p('b', 'edible', thc_pct=11.7),
    ])
    cs = _cohort_summary([menu])
    assert cs['category_avg']['flower']['dose_unit'] == 'pct'
    assert cs['category_avg']['edible']['dose_unit'] == 'mg'


def test_cohort_summary_median_is_resilient_to_mso_outlier():
    """PR 2.5 (#213): a single MSO super-store with 1,100 SKUs in the
    cohort skews the mean up to 420 - well above the 4 typical operators
    sitting at 100/200/300/400. The median pins to 300, which is what
    the report's "your menu vs cohort" comparison should anchor on.
    """
    counts = [100, 200, 300, 400, 1100]
    menus = [
        _menu(products=[_p(f's{i}-{j}', 'flower') for j in range(n)])
        for i, n in enumerate(counts)
    ]
    cs = _cohort_summary(menus)
    assert cs['median_product_count'] == 300
    assert cs['avg_product_count'] == 420  # mean dragged up by the 1100 outlier


def test_cohort_summary_even_n_median_averages_two_central_counts():
    """L3 (#355): a 10-store cohort returned
    the upper-middle count instead of the true median (the
    average of the 5th and 6th counts) because ``_cohort_summary`` used
    ``counts[len(counts) // 2]``. For an even-length cohort the median
    must average the two central elements.
    """
    # Ten counts whose 5th + 6th elements (sorted) average to 550.
    counts = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]
    assert (counts[4] + counts[5]) / 2 == 550  # sanity on the fixture
    menus = [
        _menu(products=[_p(f's{i}-{j}', 'flower') for j in range(n)])
        for i, n in enumerate(counts)
    ]
    cs = _cohort_summary(menus)
    assert cs['median_product_count'] == 550
    assert cs['median_product_count'] != 600


def test_headline_cohort_median_matches_positioning_cohort_median():
    """H4 (#355): the cohort median that feeds the catalog-size headline
    insight (``cohort_summary['median_product_count']``) must equal the
    median the positioning chassis renders (``cohort_median_products``).

    A report once showed two different cohort medians, in
    positioning and in the headline insight -
    two values for the same statistic. After the L3 even-n fix both
    sources average the two central counts, so they agree. This test
    also confirms the cohort median is computed over the COHORT (not the
    home store) - it must not equal the home's own product count.
    """
    # The positioning chassis computes its cohort median with the stdlib
    # statistics.median (the value rendered in sku_count_posture). The
    # headline insight reads cohort_summary['median_product_count']. Both
    # must agree on the same cohort product counts.
    from statistics import median as _stdlib_median

    counts = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]
    cohort_menus = [
        _menu(products=[_p(f's{i}-{j}', 'flower') for j in range(n)])
        for i, n in enumerate(counts)
    ]
    # Home store carries 600 SKUs - the value the buggy median collided
    # with. The corrected cohort median (550) must NOT equal it.
    home_count = 600

    cohort_summary = _cohort_summary(cohort_menus)
    headline_median = cohort_summary['median_product_count']
    positioning_median = int(_stdlib_median(counts))

    # Both statistics now agree on the cohort median.
    assert headline_median == positioning_median == 550
    # And the cohort median is the cohort's, not the home store's count.
    assert headline_median != home_count


# PR 5.4 (#259): below-floor THC% sanity check on per-category averages.
def test_category_breakdown_flags_concentrate_thc_below_floor() -> None:
    """A concentrate category averaging below ~50% (the
    sub-form floor for distillate/diamonds/rosin) should emit a
    'concentrate_thc_below_floor' data-quality flag."""
    menu = _menu(products=[
        _p('a', 'concentrate', thc_pct=40.0),
        _p('b', 'concentrate', thc_pct=45.0),
    ])
    bd = _category_breakdown(menu)
    flags = bd['concentrate']['data_quality_flags']
    assert 'concentrate_thc_below_floor' in flags


def test_category_breakdown_no_flag_when_concentrate_thc_above_floor() -> None:
    menu = _menu(products=[
        _p('a', 'concentrate', thc_pct=75.0),
        _p('b', 'concentrate', thc_pct=85.0),
    ])
    bd = _category_breakdown(menu)
    assert bd['concentrate']['data_quality_flags'] == []


def test_category_breakdown_flags_flower_thc_below_floor() -> None:
    """Flower averaging below 10% is implausible (raw cannabinoid sum
    confusion or category mis-mapping)."""
    menu = _menu(products=[_p('a', 'flower', thc_pct=8.0)])
    bd = _category_breakdown(menu)
    assert 'flower_thc_below_floor' in bd['flower']['data_quality_flags']


def test_category_breakdown_no_flag_for_categories_without_floor() -> None:
    """Edible / tincture / accessory have no THC% floor mapping so they
    never carry a below-floor flag."""
    menu = _menu(products=[_p('a', 'edible', thc_pct=5.0)])
    bd = _category_breakdown(menu)
    assert bd['edible']['data_quality_flags'] == []


def test_category_breakdown_excludes_placeholder_images_from_coverage():
    """image_coverage_pct used to count
    any non-null image_url, including placeholder art such as
    default.png and a no_image asset. A category with only placeholder
    images rendered as image_coverage_pct=100 while the polish card flagged
    them all - contradictory numbers in the same report.
    The placeholder filter must mirror polish_hygiene._has_good_image so
    the two surfaces agree."""
    # 5 real images + 5 default-art placeholders + 5 no_image
    # placeholders. After the fix, coverage = 5/15 = 33.3%.
    real = [
        _p(f'r{i}', 'flower', image_url='https://cdn.example.com/real-bud.jpg')
        for i in range(5)
    ]
    default_placeholders = [
        _p(f'w{i}', 'flower', image_url='https://cdn.example.com/default.png')
        for i in range(5)
    ]
    no_image_placeholders = [
        _p(f'd{i}', 'flower', image_url='https://images.example.com/no_image.jpg')
        for i in range(5)
    ]
    menu = _menu(products=real + default_placeholders + no_image_placeholders)
    bd = _category_breakdown(menu)
    assert bd['flower']['count'] == 15
    assert bd['flower']['image_coverage_pct'] == 33.3


def test_home_products_for_export_treats_placeholder_images_as_missing():
    """the polish action card counts both
    image_missing AND placeholder_image SKUs, but the CSV export
    downstream used to only catch image_missing. Result: a card said
    'fix N placeholders' but the CSV had fewer rows. The
    has_image flag must mirror polish_hygiene._has_good_image so the
    card and the CSV always agree."""
    from api.services.pipeline.executor import _home_products_for_export

    products = [
        _p('real-1', image_url='https://cdn.example.com/real-flower.jpg'),
        _p('default-art', image_url='https://cdn.example.com/default.png'),
        _p('no-image-fallback', image_url='https://images.example.com/no_image.jpg'),
        _p('no-image', image_url=None),
    ]
    menu = _menu(products=products)
    exported = _home_products_for_export(menu)
    by_id = {p['id']: p for p in exported}
    assert by_id['real-1']['has_image'] is True
    assert by_id['default-art']['has_image'] is False
    assert by_id['no-image-fallback']['has_image'] is False
    assert by_id['no-image']['has_image'] is False


def test_price_index_uses_median_of_medians_not_sku_weighted_mean():
    """Issue #304: price_index switched from SKU-weighted mean-of-means
    to median-of-medians. A 1,500-SKU chain priced premium should not
    drown out 4 normal-sized cohort independents pricing at market.

    Cohort: 4 stores at $30/g flower (50 SKUs each = 200 SKUs total)
    + 1 chain at $50/g flower (1,500 SKUs). SKU-weighted mean over the
    raw price pool: (200*30 + 1500*50)/1700 = $47.65 (chain dominates).
    Median-of-medians across the 5 store-medians: median(30, 30, 30,
    30, 50) = $30 (chain doesn't drown out the independents).

    A home priced at $30/g should land at index = 100 under the new
    method (parity with the four independents), not index ~63 under
    the old SKU-weighted method.
    """
    cohort_independents = [
        _menu(products=[
            _p(f'i{store}-{i}', 'flower', price_cents=3000)
            for i in range(50)
        ])
        for store in range(4)
    ]
    chain_store = _menu(products=[
        _p(f'chain-{i}', 'flower', price_cents=5000) for i in range(1500)
    ])
    cohort = cohort_independents + [chain_store]
    home = _menu(products=[_p(f'h-{i}', 'flower', price_cents=3000) for i in range(30)])

    from api.services.pipeline.executor import _price_index_by_category

    idx = _price_index_by_category(home, cohort)
    assert 'flower' in idx
    # Median-of-medians: home matches the 4 independents at $30.
    assert idx['flower']['index'] == 100, (
        f"expected median-of-medians to land at 100 (parity with the four "
        f"independents); got {idx['flower']['index']} - the chain's 1,500 "
        f"premium SKUs are still drowning out the independent stores."
    )
    assert idx['flower']['position'] == 'at'


def test_dedupe_leaderboard_drops_chain_twin_rows():
    """Issue #302: two rows for the same chain at nearly the same distance
    collapse to the row with the higher score. A sister store farther away and
    an unrelated store stay.
    """
    from api.services.pipeline.executor import _dedupe_leaderboard_chains

    def row(row_id: str, name: str, miles: float, score: float, count: int) -> dict:
        return {
            'id': row_id, 'name': name, 'miles': miles,
            'overall_score': score, 'product_count': count,
        }

    leaderboard = [
        row('twin-a', 'Sample Chain Dispensary', 3.0, 60.0, 300),
        row('twin-b', 'Sample Chain', 3.1, 50.0, 0),
        row('sister', 'Sample Chain', 12.0, 55.0, 200),
        row('other', 'Sample Independent', 6.0, 40.0, 100),
    ]
    out = _dedupe_leaderboard_chains(leaderboard, run_id='r1')
    assert {r['id'] for r in out} == {'twin-a', 'sister', 'other'}


def test_dedupe_leaderboard_keeps_higher_score_on_tie():
    """When a chain has two same-name rows within the radius, the row
    with the higher overall_score wins."""
    from api.services.pipeline.executor import _dedupe_leaderboard_chains

    leaderboard = [
        {'id': 'a', 'name': 'Sample Chain', 'miles': 4.0, 'overall_score': 50.0, 'product_count': 100},
        {'id': 'b', 'name': 'Sample Chain', 'miles': 4.3, 'overall_score': 60.0, 'product_count': 100},
    ]
    out = _dedupe_leaderboard_chains(leaderboard, run_id='r1')
    assert len(out) == 1
    assert out[0]['id'] == 'b'
