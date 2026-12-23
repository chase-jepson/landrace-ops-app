"""Tests for scoring.dimensions.compliance_signals."""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from api.services.scoring.dimensions.compliance_signals import DIMENSION, score
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _mk_product(**overrides) -> NormalizedProduct:
    defaults = dict(
        id='p1', name='Blue Dream 3.5g', brand='Example Farms', category='flower',
        size='3.5g', price_cents=4500, thc_pct=24.5,
        description='Classic hybrid flower, lab-tested batch, COA available, THC: 24.5%',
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


def test_empty_menu_returns_zero():
    r = score(_mk_menu([]), cohort=[])
    assert r.dimension == DIMENSION
    assert r.raw_score == 0.0
    assert 'empty_menu' in r.evidence.get('reason', '')


def test_good_data_returns_high_score():
    # All products have THC disclosed + description mentions batch/COA/tested/lab/thc:/cbd:
    menu = _mk_menu([
        _mk_product(),
        _mk_product(id='p2', description='Sativa, lab-tested, COA: https://coa.example.com, THC: 20%'),
    ])
    r = score(menu, cohort=[])
    assert r.raw_score >= 70, f'expected >=70, got {r.raw_score}'


def test_bad_data_returns_low_score():
    # No THC disclosed, no COA hints
    bad1 = _mk_product(thc_pct=None, description='A nice product.')
    bad2 = _mk_product(id='p2', thc_pct=None, description='Another nice product.')
    bad3 = _mk_product(id='p3', thc_pct=None, description=None)
    menu = _mk_menu([bad1, bad2, bad3])
    r = score(menu, cohort=[])
    assert r.raw_score < 30, f'expected <30, got {r.raw_score}'


def test_evidence_is_json_serializable():
    r = score(_mk_menu([_mk_product()]), cohort=[])
    json.dumps(r.evidence)


def test_deterministic():
    m = _mk_menu([_mk_product()])
    r1 = score(m, cohort=[])
    r2 = score(m, cohort=[])
    assert r1.raw_score == r2.raw_score
    assert r1.evidence == r2.evidence


# ---------------------------------------------------------------------------
# PR 2.6 (#158, #225): category-aware THC% denominator
# ---------------------------------------------------------------------------


def test_edibles_only_menu_with_full_mg_disclosure_gets_full_credit():
    """Issue #293: an edibles / beverages menu where every SKU labels
    its mg dose hits the 70-pt disclosure component fully, just like
    a flower-only menu where every SKU labels THC%.

    The legacy 'edibles-only menu gets free credit' behaviour silently
    masked the failure mode where a real edibles operator forgot to
    label doses - now we count those SKUs in the denominator.
    """
    edibles = [
        _mk_product(
            id=f'e{i}',
            name=f'Sativa Gummy 100mg',
            category='edible',
            size='100mg',
            thc_pct=None,
            description='Plain old gummies.',
        )
        for i in range(10)
    ]
    beverages = [
        _mk_product(
            id=f'b{i}',
            name=f'Citrus Seltzer 10mg',
            category='beverage',
            size='10mg',
            thc_pct=None,
            description='Plain old soda.',
        )
        for i in range(5)
    ]
    menu = _mk_menu(edibles + beverages)
    r = score(menu, cohort=[])
    assert r.evidence['thc_relevant_total'] == 0
    assert r.evidence['thc_ratio'] == 1.0
    assert r.evidence['mg_dosed_total'] == 15
    assert r.evidence['mg_dosed_disclosed_count'] == 15
    assert r.evidence['mg_ratio'] == 1.0
    assert r.evidence['disclosure_ratio'] == 1.0
    # 70 from full dose disclosure + 0 from COA (descriptions don't
    # mention COA tokens).
    assert r.raw_score == pytest.approx(70.0, abs=0.01)


def test_edibles_only_menu_with_missing_mg_loses_disclosure_credit():
    """Issue #293: an edibles operator who never surfaces the per-
    serving mg dose used to coast on the legacy 'edibles aren't THC-
    relevant' exemption. The denominator now includes them, so the
    disclosure component drops to zero and the dimension reads as the
    gap it actually is.
    """
    edibles = [
        _mk_product(
            id=f'e{i}',
            name='Mystery Gummy',
            category='edible',
            thc_pct=None,
            description='Plain old gummies.',
        )
        for i in range(10)
    ]
    menu = _mk_menu(edibles)
    r = score(menu, cohort=[])
    assert r.evidence['mg_dosed_total'] == 10
    assert r.evidence['mg_dosed_disclosed_count'] == 0
    assert r.evidence['disclosure_ratio'] == 0.0
    # 0 from disclosure + 0 from COA -> raw 0 (no THC%-relevant SKUs
    # so the coa_floor doesn't apply either).
    assert r.raw_score == pytest.approx(0.0, abs=0.01)


def test_mixed_menu_excludes_edibles_from_denominator():
    """100 flower (90 with THC%) + 50 edibles (no THC%) -> ratio = 90/100."""
    flower_with = [
        _mk_product(id=f'f{i}', category='flower', thc_pct=22.0, description='x')
        for i in range(90)
    ]
    flower_without = [
        _mk_product(id=f'fn{i}', category='flower', thc_pct=None, description='x')
        for i in range(10)
    ]
    edibles = [
        _mk_product(id=f'e{i}', category='edible', thc_pct=None, description='x')
        for i in range(50)
    ]
    menu = _mk_menu(flower_with + flower_without + edibles)
    r = score(menu, cohort=[])
    assert r.evidence['thc_relevant_total'] == 100
    assert r.evidence['thc_disclosed_count'] == 90
    assert r.evidence['thc_ratio'] == pytest.approx(0.9, abs=0.001)


def test_full_disclosure_across_categories_ratio_is_one():
    """100 flower with THC% + 50 edibles (THC% is meaningless there)."""
    flower = [
        _mk_product(id=f'f{i}', category='flower', thc_pct=22.0, description='x')
        for i in range(100)
    ]
    edibles = [
        _mk_product(id=f'e{i}', category='edible', size='100mg', thc_pct=None, description='x')
        for i in range(50)
    ]
    menu = _mk_menu(flower + edibles)
    r = score(menu, cohort=[])
    assert r.evidence['thc_ratio'] == 1.0


def test_no_thc_relevant_disclose_drops_thc_component():
    """100 flower with no THC% -> ratio = 0; coa stays unchanged."""
    flower = [
        _mk_product(
            id=f'f{i}',
            category='flower',
            thc_pct=None,
            description='No mention.',
        )
        for i in range(100)
    ]
    menu = _mk_menu(flower)
    r = score(menu, cohort=[])
    assert r.evidence['thc_ratio'] == 0.0
    # No COA tokens in the description either.
    assert r.evidence['coa_ratio'] == 0.0
    assert r.raw_score == pytest.approx(0.0, abs=0.01)


def test_preroll_spelling_variants_count_toward_denominator():
    """Both 'preroll' (no hyphen) and 'pre-roll' should count, since
    NormalizedProduct may carry either spelling depending on the menu."""
    a = _mk_product(id='a', category='preroll', thc_pct=22.0, description='x')
    b = _mk_product(id='b', category='pre-roll', thc_pct=None, description='x')
    menu = _mk_menu([a, b])
    r = score(menu, cohort=[])
    assert r.evidence['thc_relevant_total'] == 2
    assert r.evidence['thc_disclosed_count'] == 1


def test_topicals_and_accessories_are_excluded():
    """Topicals and accessories don't disclose THC%; should NOT count."""
    products = [
        _mk_product(id='t1', category='topical', thc_pct=None, description='x'),
        _mk_product(id='t2', category='tincture', thc_pct=None, description='x'),
        _mk_product(id='a1', category='accessory', thc_pct=None, description='x'),
        _mk_product(id='p1', category='plant', thc_pct=None, description='x'),
    ]
    menu = _mk_menu(products)
    r = score(menu, cohort=[])
    assert r.evidence['thc_relevant_total'] == 0
    assert r.evidence['thc_ratio'] == 1.0


def test_coa_floor_caps_score_when_flower_menu_lacks_coa_hints():
    """a 100-flower menu where every SKU discloses
    THC% but zero descriptions mention lab/COA/batch would naively score
    in the 70s (70 * 1.0 + 30 * 0.0 = 70.0). The COA floor must cap that
    at 50 so the dimension doesn't render as 'a Win' when the operator
    is actually invisible on lab disclosure."""
    flower = [
        _mk_product(
            id=f'f{i}',
            category='flower',
            thc_pct=22.0,
            description='Just a vibe.',
        )
        for i in range(100)
    ]
    menu = _mk_menu(flower)
    r = score(menu, cohort=[])
    assert r.evidence['thc_ratio'] == 1.0
    assert r.evidence['coa_ratio'] == 0.0
    assert r.evidence['coa_floor_applied'] is True
    assert r.raw_score == pytest.approx(50.0, abs=0.01)


def test_coa_floor_does_not_apply_to_edibles_only_menu():
    """Pure-edibles operator has no flower-equivalent SKU to lab-test;
    the COA floor must skip them so they don't get punished for following
    category convention.

    Issue #293: edibles still owe per-serving-mg disclosure. Names
    that surface the mg dose hit the full disclosure component; this
    test pins the 'mg labeled' path so the COA floor stays gated to
    flower/vape/concentrate/preroll without losing the dose credit
    edibles operators rightly earn.
    """
    edibles = [
        _mk_product(
            id=f'e{i}',
            name='House Gummy 10mg',
            category='edible',
            size='100mg',
            thc_pct=None,
            description='Just gummies.',
        )
        for i in range(20)
    ]
    menu = _mk_menu(edibles)
    r = score(menu, cohort=[])
    assert r.evidence['thc_relevant_total'] == 0
    assert r.evidence['thc_ratio'] == 1.0
    assert r.evidence['mg_dosed_total'] == 20
    assert r.evidence['mg_dosed_disclosed_count'] == 20
    assert r.evidence['coa_floor_applied'] is False
    # 70 from full mg disclosure + 0 from COA = 70.
    assert r.raw_score == pytest.approx(70.0, abs=0.01)


def test_coa_floor_does_not_apply_when_coa_ratio_above_threshold():
    """When coa_ratio >= 0.4, the floor must not engage even if the score
    is high - the dimension is reading as genuinely strong, not a fluke."""
    flower = [
        _mk_product(
            id=f'f{i}',
            category='flower',
            thc_pct=22.0,
            description='COA available on request, lab tested, batch logged.',
        )
        for i in range(10)
    ]
    menu = _mk_menu(flower)
    r = score(menu, cohort=[])
    assert r.evidence['coa_ratio'] >= 0.4
    assert r.evidence['coa_floor_applied'] is False
    # 70 (full THC) + 30 (full COA) = 100.
    assert r.raw_score == pytest.approx(100.0, abs=0.01)


def test_vape_hardware_excluded_from_thc_relevant_denominator():
    """Issue #319: vape hardware (batteries, chargers, empty carts) is
    listed under category 'vape' on most menus but carries zero
    cannabinoid content. Flagging it as 'missing THC%' is meaningless
    and inflates the denominator. The hardware filter must drop these
    SKUs before computing thc_ratio.
    """
    real_carts = [
        _mk_product(id=f'r{i}', category='vape', thc_pct=88.5, description='Live resin cart')
        for i in range(5)
    ]
    hardware = [
        _mk_product(id='h1', name='710 Labs Black Battery', category='vape', thc_pct=None, description='Battery'),
        _mk_product(id='h2', name='Examplevape Battery Pen', category='vape', thc_pct=None, description='Pen'),
        _mk_product(id='h3', name='Empty 510 Cartridge', category='vape', thc_pct=None, description='Empty cart'),
        _mk_product(id='h4', name='USB-C Charger', category='vape', thc_pct=None, description='Charger'),
    ]
    menu = _mk_menu(real_carts + hardware)
    r = score(menu, cohort=[])
    # 5 real carts, all disclose THC. Hardware (4) excluded.
    assert r.evidence['thc_relevant_total'] == 5
    assert r.evidence['thc_disclosed_count'] == 5
    assert r.evidence['hardware_excluded_count'] == 4
    assert r.evidence['thc_ratio'] == 1.0


def test_hardware_match_is_name_based_not_category_based():
    """A flower SKU named 'Pre-pack Battery' (hypothetical) should NOT
    be excluded - the filter only matches when the SKU is actually
    hardware. We mirror the regex behavior: name carries the keyword
    AND category is in the THC%-relevant set.

    But the broader principle: drop only when name signals hardware.
    Flower SKUs named without hardware tokens stay in the denominator
    regardless.
    """
    p = _mk_product(id='f1', name='Pre-pack OG Kush', category='flower', thc_pct=None, description='Flower')
    menu = _mk_menu([p])
    r = score(menu, cohort=[])
    assert r.evidence['thc_relevant_total'] == 1
    assert r.evidence['hardware_excluded_count'] == 0
