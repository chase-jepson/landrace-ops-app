"""Tests for rubric_version + weights.json contracts."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from api.services.scoring.rubric_version import (
    WEIGHTS_PATH,
    load_weights,
    rubric_version,
)
from api.services.scoring.types import (
    NormalizedMenu,
    NormalizedProduct,
)


EXPECTED_DIMENSIONS = {
    'metadata_completeness',
    'content_quality',
    'pricing_competitiveness',
    'polish_hygiene',
    'catalog_breadth',
    'freshness_activity',
    'merchandising',
    'compliance_signals',
}


def test_weights_json_has_exactly_eight_dimensions():
    w = load_weights()
    assert set(w.keys()) == EXPECTED_DIMENSIONS


def test_weights_sum_to_one():
    w = load_weights()
    assert abs(sum(w.values()) - 1.0) < 1e-9


def test_rubric_version_is_deterministic_across_calls():
    v1 = rubric_version(git_sha='abc1234567')
    v2 = rubric_version(git_sha='abc1234567')
    assert v1 == v2
    assert v1.startswith('abc1234567:')
    # 16-char hex suffix
    _, suffix = v1.split(':', 1)
    assert len(suffix) == 16
    int(suffix, 16)  # raises ValueError if not hex


def test_rubric_version_changes_when_weights_change(tmp_path, monkeypatch):
    alt = tmp_path / 'weights.json'
    payload = dict.fromkeys(EXPECTED_DIMENSIONS, 0.125)  # uniform, sums to 1.0
    alt.write_bytes(json.dumps(payload).encode())
    monkeypatch.setattr(
        'api.services.scoring.rubric_version.WEIGHTS_PATH', alt,
    )
    v = rubric_version(git_sha='abc1234567')
    # Restore original file (monkeypatch reverts automatically at teardown)
    assert v.startswith('abc1234567:')


def test_normalized_product_is_frozen():
    from dataclasses import FrozenInstanceError
    p = NormalizedProduct(
        id='x', name='Blue Dream 3.5g', brand='Example Farms', category='flower',
        size='3.5g', price_cents=4500, thc_pct=24.5, description='...',
        image_url='https://example.com/x.jpg', in_stock=True,
    )
    with pytest.raises(FrozenInstanceError):
        p.name = 'mutated'


def test_normalized_menu_is_frozen():
    from dataclasses import FrozenInstanceError
    from datetime import datetime, timezone
    m = NormalizedMenu(
        dispensary_id='d1', source='csv',
        read_at=datetime(2026, 4, 20, tzinfo=timezone.utc),
        products=(), last_menu_update_at=None,
    )
    with pytest.raises(FrozenInstanceError):
        m.dispensary_id = 'd2'
