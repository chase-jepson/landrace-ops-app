"""Unit tests for the market-maturity tier lookup (PR 4.1, #156, #209).

The tier mapping is the canonical state -> tier table from
the reference library's pricing guide. These tests pin a few
representative tiers + the unknown fallback so a future edit that
silently drops a state from the map does not slip past CI.
"""
from __future__ import annotations

import pytest

from api.services.market_tier import (
    descriptor_for_state,
    tier_for_state,
)


@pytest.mark.parametrize(
    'state,expected',
    [
        ('NJ', 'emerging'),
        ('CO', 'saturated'),
        ('OR', 'saturated'),
        ('WA', 'mature'),
        ('CA', 'mature'),
        ('FL', 'new'),
        ('OH', 'new'),
    ],
)
def test_tier_for_state_maps_named_states(state: str, expected: str) -> None:
    assert tier_for_state(state) == expected


def test_tier_for_state_lowercase_input() -> None:
    """Lookup is case-insensitive so DB rows with 'nj' work the same as 'NJ'."""
    assert tier_for_state('nj') == 'emerging'


def test_tier_for_state_unmapped_returns_unknown() -> None:
    """States outside the canonical map default to 'unknown' instead of guessing."""
    assert tier_for_state('TX') == 'unknown'


def test_tier_for_state_none_returns_unknown() -> None:
    assert tier_for_state(None) == 'unknown'


def test_tier_for_state_empty_returns_unknown() -> None:
    assert tier_for_state('') == 'unknown'


def test_descriptor_for_emerging_state_has_pricing_note() -> None:
    """The Emerging descriptor's pricing_note must mention the 50-100% spread.

    The report-cover callout reads this directly, so the literal string
    needs to stay stable.
    """
    desc = descriptor_for_state('NJ')
    assert desc.tier == 'emerging'
    assert desc.label == 'Emerging'
    assert '50-100% above' in desc.pricing_note


def test_descriptor_for_saturated_state_has_pricing_note() -> None:
    desc = descriptor_for_state('OR')
    assert desc.tier == 'saturated'
    assert desc.label == 'Saturated'
    assert '30-50%' in desc.pricing_note


def test_descriptor_for_unknown_state_is_blank() -> None:
    """Unknown states must surface no pricing copy so the FE can suppress cleanly."""
    desc = descriptor_for_state('TX')
    assert desc.tier == 'unknown'
    assert desc.pricing_note == ''
