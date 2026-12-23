"""Tests for scoring.dimensions.polish_hygiene."""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from api.services.scoring.dimensions.polish_hygiene import DIMENSION, score
from api.services.scoring.types import NormalizedMenu, NormalizedProduct
from api.services.menu_ingest.image_probe import ProbeResult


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


def test_empty_menu_returns_zero():
    r = score(_mk_menu([]), cohort=[])
    assert r.dimension == DIMENSION
    assert r.raw_score == 0.0
    assert 'empty_menu' in r.evidence.get('reason', '')


def test_good_data_returns_high_score():
    menu = _mk_menu([_mk_product(), _mk_product(id='p2', name='OG Kush 1g', image_url='https://example.com/og.jpg')])
    r = score(menu, cohort=[])
    assert r.raw_score >= 70, f'expected >=70, got {r.raw_score}'


def test_bad_data_returns_low_score():
    # All products have bad names or missing/placeholder images
    bad1 = _mk_product(image_url=None, name='test')
    bad2 = _mk_product(id='p2', image_url='https://cdn/placeholder.png', name='untitled')
    bad3 = _mk_product(id='p3', image_url='https://cdn/no-image.png', name='---')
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
# Issue #133: image_probe sidecar (broken-image detection)
# ---------------------------------------------------------------------------


def test_probe_none_preserves_pre_133_behavior():
    """Regression-safe: image_probe=None must score the same as before #133.

    A single product with a good URL ought to score 100 with no probe and
    100 again when image_probe is explicitly None.
    """
    menu = _mk_menu([_mk_product()])
    no_probe = score(menu, cohort=[], image_probe=None)
    default = score(menu, cohort=[])
    assert no_probe.raw_score == default.raw_score == 100.0
    # broken_image evidence key is always present so the panel UI doesn't
    # have to defensively check existence — just renders 0 here.
    assert no_probe.evidence['broken_image'] == 0
    assert default.evidence['broken_image'] == 0


def test_broken_url_decrements_score_and_increments_counter():
    """A 404 URL counts in `broken_image` and drags the raw score down."""
    p1 = _mk_product(image_url='https://cdn/ok.jpg')
    p2 = _mk_product(id='p2', image_url='https://cdn/missing.jpg')
    probe = {
        'https://cdn/ok.jpg': ProbeResult(status_code=200, broken=False),
        'https://cdn/missing.jpg': ProbeResult(status_code=404, broken=True),
    }
    r = score(_mk_menu([p1, p2]), cohort=[], image_probe=probe)
    assert r.evidence['broken_image'] == 1
    assert r.evidence['good_count'] == 1
    # 1 of 2 good → 50.
    assert r.raw_score == 50.0


def test_timeout_counts_as_broken():
    """ProbeResult(status_code=None, broken=True) — network error path."""
    p1 = _mk_product(image_url='https://cdn/timeout.jpg')
    probe = {
        'https://cdn/timeout.jpg': ProbeResult(status_code=None, broken=True),
    }
    r = score(_mk_menu([p1]), cohort=[], image_probe=probe)
    assert r.evidence['broken_image'] == 1
    assert r.raw_score == 0.0


def test_mutual_exclusivity_missing_beats_placeholder_beats_broken():
    """Tie-break order: missing > placeholder > broken.

    A product can't be both missing AND placeholder AND broken — only the
    most-specific bucket counts. Verify each gets the right counter.
    """
    missing = _mk_product(id='p_miss', image_url=None)
    placeholder = _mk_product(
        id='p_ph', image_url='https://cdn/no-image.png',
    )
    broken = _mk_product(id='p_br', image_url='https://cdn/legit.jpg')
    good = _mk_product(id='p_ok', image_url='https://cdn/real.jpg')
    probe = {
        # Note: even though we ALSO mark the placeholder URL as broken in
        # the probe sidecar, the placeholder bucket wins because it's
        # checked first.
        'https://cdn/no-image.png': ProbeResult(status_code=404, broken=True),
        'https://cdn/legit.jpg': ProbeResult(status_code=500, broken=True),
        'https://cdn/real.jpg': ProbeResult(status_code=200, broken=False),
    }
    r = score(
        _mk_menu([missing, placeholder, broken, good]),
        cohort=[],
        image_probe=probe,
    )
    assert r.evidence['image_missing'] == 1
    assert r.evidence['placeholder_image'] == 1
    assert r.evidence['broken_image'] == 1
    assert r.evidence['good_count'] == 1
    # Each bucket counted exactly once: 1 of 4 good → 25.
    assert r.raw_score == 25.0
    # Sum of buckets equals total — proof of mutual exclusivity.
    total = (
        r.evidence['image_missing']
        + r.evidence['placeholder_image']
        + r.evidence['broken_image']
        + r.evidence['good_count']
    )
    assert total == r.evidence['total']


def test_url_not_in_probe_dict_is_treated_as_good():
    """A URL absent from the sidecar (e.g. probe didn't run on it) is
    NOT counted as broken — only explicit broken=True flags it.
    """
    p1 = _mk_product(image_url='https://cdn/probed.jpg')
    p2 = _mk_product(id='p2', image_url='https://cdn/not-probed.jpg')
    probe = {
        'https://cdn/probed.jpg': ProbeResult(status_code=200, broken=False),
    }
    r = score(_mk_menu([p1, p2]), cohort=[], image_probe=probe)
    assert r.evidence['broken_image'] == 0
    assert r.evidence['good_count'] == 2
    assert r.raw_score == 100.0


def test_evidence_with_probe_is_json_serializable():
    probe = {
        'https://example.com/bd.jpg': ProbeResult(status_code=200, broken=False),
    }
    r = score(_mk_menu([_mk_product()]), cohort=[], image_probe=probe)
    json.dumps(r.evidence)


# ---------------------------------------------------------------------------
# Issue #134: low-res image flag
# ---------------------------------------------------------------------------


def test_low_res_image_counted_and_evidence_key_present():
    """A product whose image was parsed at <400px short side is counted
    in low_res_image and drags the raw score down."""
    p_full = _mk_product(id='p1', image_url='https://cdn/full.jpg')
    p_thumb = _mk_product(id='p2', image_url='https://cdn/thumb.jpg')
    probe = {
        'https://cdn/full.jpg': ProbeResult(
            status_code=200, broken=False, width=1200, height=1200, low_res=False,
        ),
        'https://cdn/thumb.jpg': ProbeResult(
            status_code=200, broken=False, width=100, height=100, low_res=True,
        ),
    }
    r = score(_mk_menu([p_full, p_thumb]), cohort=[], image_probe=probe)
    assert r.evidence['low_res_image'] == 1
    assert r.evidence['good_count'] == 1
    assert r.raw_score == 50.0


def test_low_res_evidence_key_always_present_even_without_probe():
    """The Polish & Hygiene panel needs a stable key set - low_res_image
    renders 0 when the probe sidecar is missing."""
    r = score(_mk_menu([_mk_product()]), cohort=[])
    assert r.evidence['low_res_image'] == 0


def test_low_res_none_does_not_ding_operator():
    """ProbeResult.low_res=None (parser couldn't measure dims) leaves the
    operator unpenalized - the product still counts as good."""
    probe = {
        'https://example.com/bd.jpg': ProbeResult(
            status_code=200, broken=False, width=None, height=None, low_res=None,
        ),
    }
    r = score(_mk_menu([_mk_product()]), cohort=[], image_probe=probe)
    assert r.evidence['low_res_image'] == 0
    assert r.evidence['good_count'] == 1
    assert r.raw_score == 100.0


def test_low_res_mutually_exclusive_with_broken():
    """A URL that's broken=True AND low_res=True (theoretically impossible
    since we skip the GET on broken URLs - but a malformed cache row could
    surface this) counts in broken only. Broken wins."""
    p = _mk_product(image_url='https://cdn/broken-and-tiny.jpg')
    probe = {
        'https://cdn/broken-and-tiny.jpg': ProbeResult(
            status_code=500, broken=True, width=50, height=50, low_res=True,
        ),
    }
    r = score(_mk_menu([p]), cohort=[], image_probe=probe)
    assert r.evidence['broken_image'] == 1
    assert r.evidence['low_res_image'] == 0
    assert r.evidence['good_count'] == 0
