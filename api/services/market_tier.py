"""Market maturity tier lookup.

The 4-tier model classifies US cannabis markets by competitive
dynamics and supply/demand balance. Pricing benchmarks, margin
guidance, and assortment depth all index to the tier. This module
exposes a state -> tier mapping + a small descriptor table so the
report can render market-context callouts.

The table reflects 2025-2026 market conditions. Update it when markets
shift tiers (e.g. MI moved from Emerging to Mature in 2024-2025).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Tier = Literal['saturated', 'mature', 'emerging', 'new', 'unknown']


@dataclass(frozen=True)
class TierDescriptor:
    """Small descriptor table for one market tier.

    The fields are sized for a one-line callout in the report cover:
    a label, a single-sentence summary of the market structure, and a
    pricing note that says what an operator should expect in that
    pricing environment.
    """

    tier: Tier
    label: str
    summary: str
    pricing_note: str


_DESCRIPTORS: dict[Tier, TierDescriptor] = {
    'saturated': TierDescriptor(
        tier='saturated',
        label='Saturated',
        summary='Mature recreational market with structural oversupply.',
        pricing_note=(
            'Wholesale floors are at or below cost. Retail prices are 30-50% '
            'below mature-market levels for equivalent products.'
        ),
    ),
    'mature': TierDescriptor(
        tier='mature',
        label='Mature',
        summary=(
            'Established 5+ year recreational market with healthy '
            'competitive dynamics.'
        ),
        pricing_note=(
            'Pricing has stabilized at sustainable levels. Brand and quality '
            'differentiation drives premium more than scarcity.'
        ),
    ),
    'emerging': TierDescriptor(
        tier='emerging',
        label='Emerging',
        summary=(
            'Limited-license recreational market with demand exceeding supply.'
        ),
        pricing_note=(
            'Retail prices run 50-100% above mature markets. Margins are wide '
            'today and will compress in 18-24 months as supply expands.'
        ),
    ),
    'new': TierDescriptor(
        tier='new',
        label='New/Medical-only',
        summary=(
            'Pre-recreational or just-launched market with constrained supply.'
        ),
        pricing_note=(
            'Compliance overhead and limited competition keep prices high. '
            'Patient base may be the entire addressable demand.'
        ),
    ),
    'unknown': TierDescriptor(
        tier='unknown',
        label='Unknown',
        summary='Market context not classified.',
        pricing_note='',
    ),
}

# State -> tier mapping (2025-2026 conditions).
# Other states default to 'unknown' from ``tier_for_state`` so
# the callout simply suppresses rather than mis-classifies.
_STATE_TIER: dict[str, Tier] = {
    'OR': 'saturated', 'CO': 'saturated',
    'WA': 'mature', 'CA': 'mature', 'NV': 'mature', 'MA': 'mature', 'MI': 'mature',
    'IL': 'emerging', 'AZ': 'emerging', 'NJ': 'emerging', 'NY': 'emerging',
    'CT': 'emerging', 'MO': 'emerging', 'MD': 'emerging', 'VA': 'emerging',
    'FL': 'new', 'PA': 'new', 'OH': 'new', 'MN': 'new', 'DE': 'new',
}


def tier_for_state(state: str | None) -> Tier:
    """Return the maturity tier for a 2-letter state code.

    ``'unknown'`` is returned for falsy input or any unmapped state.
    """
    if not state:
        return 'unknown'
    return _STATE_TIER.get(state.upper(), 'unknown')


def descriptor_for_state(state: str | None) -> TierDescriptor:
    """Return the full TierDescriptor for the given state code."""
    return _DESCRIPTORS[tier_for_state(state)]
