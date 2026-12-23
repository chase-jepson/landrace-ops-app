"""Tests for scoring.dimensions.catalog_breadth.

PR 5.12 (#289): the rubric was rebuilt to weight depth-per-category and
flagship-basket coverage instead of capping at 8 categories. Tests now
exercise the differentiation contract (1000-SKU MSO vs 100-SKU specialty
must be 10+ points apart) and the new depth-target / flagship-basket
evidence shape.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

from api.services.scoring.dimensions.catalog_breadth import DIMENSION, score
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


def _full_assortment(*, target_pct: float) -> list[NormalizedProduct]:
    """Build a healthy multi-category menu hitting target_pct of the
    per-category depth target, plus every flagship size. target_pct=1.0
    is a full-line MSO that should hit the rubric ceiling.

    plan is (category, depth_target, default_size) and the flagship-
    size SKU is appended on top so a flower target of 40 means 40
    primary 3.5g SKUs, NOT 40 minus the flagships.
    """
    plan = (
        ('flower', 40, '3.5g'),
        # vape needs BOTH 0.5g and 1g flagship sizes carried; we issue
        # 15 of each so total still hits the 30 depth target.
        ('vape', 15, '0.5g'),
        ('vape', 15, '1g'),
        ('edible', 20, '100mg'),
        ('preroll', 25, '1g'),
        ('concentrate', 15, '1g'),
        ('tincture', 8, '1oz'),
        ('topical', 8, '1oz'),
        ('beverage', 5, '12oz'),
        ('accessory', 10, '1g'),
    )
    products: list[NormalizedProduct] = []
    pid = 0
    for cat, target, size in plan:
        n = max(0, int(round(target * target_pct)))
        for _ in range(n):
            pid += 1
            products.append(
                _mk_product(id=f'p{pid}', category=cat, size=size)
            )
    return products


def test_empty_menu_returns_zero():
    r = score(_mk_menu([]), cohort=[])
    assert r.dimension == DIMENSION
    assert r.raw_score == 0.0
    assert 'empty_menu' in r.evidence.get('reason', '')


def test_eight_placeholder_categories_score_low():
    """A wide-and-shallow menu (every category at 1 SKU) used to top out
    when the rubric only counted distinct categories. New rubric: each
    category contributes weight * (1/target), and 1/40 weighted flower
    barely registers. Score must read as the structural breadth gap it
    is.
    """
    cats = ['flower', 'edible', 'vape', 'concentrate', 'preroll',
            'tincture', 'topical', 'accessory']
    products = [_mk_product(id=f'p{i}', category=c) for i, c in enumerate(cats)]
    r = score(_mk_menu(products), cohort=[])
    assert r.raw_score < 30, (
        f'expected wide-and-shallow menu < 30, got {r.raw_score}'
    )
    # category_count still excludes placeholders for backwards-compat.
    assert r.evidence['category_count'] == 0
    assert sorted(r.evidence['placeholder_categories']) == sorted(cats)


def test_full_line_mso_scores_in_top_band():
    """A store hitting every per-category depth target plus every
    flagship basket should top out near 100 - that's the rubric ceiling
    the new score reserves for assortment leaders.
    """
    r = score(_mk_menu(_full_assortment(target_pct=1.0)), cohort=[])
    assert r.raw_score >= 95, (
        f'expected full-line MSO >= 95, got {r.raw_score}'
    )
    assert r.evidence['flagship_baskets_missing'] == []


def test_specialty_flower_only_store_scores_mid_band():
    """A focused flower-only operator with 40 flower SKUs hits the
    flower depth target but contributes 0 on every other category. The
    new rubric should produce a mid-band score reflecting the narrow
    focus, NOT punish them to single digits.
    """
    products = [
        _mk_product(id=f'p{i}', category='flower', size='3.5g')
        for i in range(40)
    ]
    r = score(_mk_menu(products), cohort=[])
    # Flower weight 30 of total 108 -> 90 * 30/108 ~= 25 from depth.
    # Flagship contribution: only flower 3.5g present = 2 of 5 baskets.
    # Total ~= 25 + 2*2 = 29. Mid-band, not top, not bottom.
    assert 20 <= r.raw_score <= 50, (
        f'flower-only specialty should land mid-band, got {r.raw_score}'
    )


def test_mso_vs_specialty_differentiation_is_at_least_10_points():
    """Acceptance criterion from #289: 1000-SKU MSO and 100-SKU
    specialty must not score within 3 points. We use target-driven
    fixtures to keep the test deterministic across rubric-tuning
    iterations.
    """
    mso = _mk_menu(_full_assortment(target_pct=1.0))
    specialty = _mk_menu(_full_assortment(target_pct=0.3))
    mso_score = score(mso, cohort=[]).raw_score
    specialty_score = score(specialty, cohort=[]).raw_score
    delta = mso_score - specialty_score
    assert delta >= 10, (
        f'MSO vs specialty must differentiate >= 10 points, '
        f'got mso={mso_score}, specialty={specialty_score}, delta={delta}'
    )


def test_flagship_basket_penalty_lands_on_score():
    """An assortment that hits every depth target but skips the
    flagship sizes (only 7g flower, no 3.5g; only edible 10mg, no
    100mg) must still drop the flagship-basket points and read lower
    than the same depth WITH flagship coverage.
    """
    # Same depth as a full-line MSO, but the flagship sizes are swapped
    # out for adjacent sizes that don't match the basket list.
    plan = (
        ('flower', 40, '7g'),    # no 3.5g
        ('vape', 30, '0.3g'),    # no 0.5g or 1g
        ('edible', 20, '10mg'),  # no 100mg
        ('preroll', 25, '0.5g'),  # no 1g
        ('concentrate', 15, '1g'),
    )
    products = []
    pid = 0
    for cat, n, size in plan:
        for _ in range(n):
            pid += 1
            products.append(_mk_product(id=f'p{pid}', category=cat, size=size))
    r = score(_mk_menu(products), cohort=[])
    assert r.evidence['flagship_baskets_missing'] == [
        'flower 3.5g', 'vape 0.5g', 'vape 1g',
        'edible 100mg', 'preroll 1g',
    ]
    assert r.evidence['flagship_basket_score'] == 0.0


def test_placeholder_categories_excluded_from_count():
    """Earlier rubric (PR 2.5): a category with <3 SKUs is a placeholder.
    The new rubric still surfaces placeholders on evidence so the FE
    panel renders them as such; category_count still excludes them for
    backwards-compatibility.
    """
    products = []
    for c in ['flower', 'edible', 'vape', 'concentrate', 'preroll']:
        for j in range(5):
            products.append(_mk_product(id=f'{c}{j}', category=c, size='1g'))
    products.append(_mk_product(id='tincture1', category='tincture', size='1oz'))
    r = score(_mk_menu(products), cohort=[])
    assert r.evidence['category_count'] == 5
    assert r.evidence['real_categories'] == [
        'concentrate', 'edible', 'flower', 'preroll', 'vape',
    ]
    assert r.evidence['placeholder_categories'] == ['tincture']
    assert r.evidence['distinct_categories'] == r.evidence['real_categories']


def test_thin_single_category_returns_low_score():
    """Only 3 flower SKUs of the same size: tiny depth contribution +
    flagship credit only for 3.5g if present. Should read below 20.
    """
    menu = _mk_menu([
        _mk_product(),
        _mk_product(id='p2'),
        _mk_product(id='p3'),
    ])
    r = score(menu, cohort=[])
    assert r.raw_score < 20, f'expected <20, got {r.raw_score}'


def test_evidence_is_json_serializable():
    r = score(_mk_menu([_mk_product()]), cohort=[])
    json.dumps(r.evidence)


def test_deterministic():
    m = _mk_menu([_mk_product()])
    r1 = score(m, cohort=[])
    r2 = score(m, cohort=[])
    assert r1.raw_score == r2.raw_score
    assert r1.evidence == r2.evidence


def test_must_carry_coverage_marks_covered_categories():
    """Issue #325: a full-line MSO that clears the 10-SKU must-carry
    gate in every must-carry category gets 'covered' across the board."""
    r = score(_mk_menu(_full_assortment(target_pct=1.0)), cohort=[])
    coverage = r.evidence['must_carry_coverage']
    for cat in ['flower', 'vape', 'edible', 'preroll', 'concentrate']:
        assert coverage[cat]['verdict'] == 'covered', (
            f"{cat} should be covered, got {coverage[cat]}"
        )
    assert r.evidence['must_carry_gaps'] == []


def test_must_carry_coverage_flags_uncovered_when_below_ten_skus():
    """Issue #325: a category with 1-9 SKUs reads as 'uncovered'
    (placeholder assortment, depth gap to close), not 'covered'. This
    is the legibility fix the report needs - a 3-SKU
    concentrate section must not pass as a real assortment."""
    products = [
        _mk_product(id=f'fl{i}', category='flower', size='3.5g')
        for i in range(40)
    ]
    products += [
        _mk_product(id=f'co{i}', category='concentrate', size='1g')
        for i in range(3)  # below the 10-SKU gate
    ]
    r = score(_mk_menu(products), cohort=[])
    coverage = r.evidence['must_carry_coverage']
    assert coverage['flower']['verdict'] == 'covered'
    assert coverage['concentrate']['verdict'] == 'uncovered'
    assert coverage['concentrate']['sku_count'] == 3
    assert coverage['concentrate']['depth_gap'] == 7
    assert 'concentrate' in r.evidence['must_carry_gaps']
    assert 'flower' not in r.evidence['must_carry_gaps']


def test_must_carry_coverage_marks_missing_when_zero_skus():
    """Issue #325: 'missing' (0 SKUs) is distinct from 'uncovered'
    (1-9 SKUs) - the gap framing differs for an operator who doesn't
    carry the category at all vs one who carries a placeholder."""
    products = [
        _mk_product(id=f'fl{i}', category='flower', size='3.5g')
        for i in range(40)
    ]
    # vape, edible, preroll, concentrate all absent.
    r = score(_mk_menu(products), cohort=[])
    coverage = r.evidence['must_carry_coverage']
    for absent_cat in ['vape', 'edible', 'preroll', 'concentrate']:
        assert coverage[absent_cat]['verdict'] == 'missing'
        assert coverage[absent_cat]['sku_count'] == 0
        assert coverage[absent_cat]['depth_gap'] == 10
    assert set(r.evidence['must_carry_gaps']) == {
        'vape', 'edible', 'preroll', 'concentrate',
    }


def test_must_carry_depth_target_published_in_evidence():
    """The 10-SKU gate value lives in evidence so the FE can render
    'covered (10+ SKUs)' / 'uncovered (3 of 10 SKUs)' without hard-
    coding the threshold."""
    r = score(_mk_menu([_mk_product()]), cohort=[])
    assert r.evidence['must_carry_depth_target'] == 10
