"""Chain-affiliation classifier (issue #315).

The market scan leaderboard treats a regional chain, a mid-size
chain, and a national MSO as peer-equivalents to an
independent operator. Chain math is structurally different from
independent math: an MSO has central pricing, central procurement,
brand-house contracts, and a corporate AOR. Surface the affiliation
on the leaderboard so the operator reads 'who am I actually competing
against' instead of a flat list of names.

Editorial-friendly band thresholds (independent / small-chain /
regional-MSO / national-MSO). Derived from the live dispensary count
under each parent brand - no separate registry to maintain.
"""
from __future__ import annotations

from typing import Literal


ChainAffiliationSlug = Literal[
    'independent', 'small_chain', 'regional_mso', 'national_mso',
]


# Band thresholds. Edges deliberately wide so the bucket label is stable
# even when a chain opens/closes one location quarter-to-quarter:
#   - 1 store:        independent
#   - 2-5 stores:     small_chain
#   - 6-20 stores:    regional_mso
#   - 21+ stores:     national_mso
_SMALL_CHAIN_MIN = 2
_REGIONAL_MSO_MIN = 6
_NATIONAL_MSO_MIN = 21


def classify_chain_affiliation(
    *,
    parent_brand_id: str | None,
    chain_size: int | None,
) -> ChainAffiliationSlug:
    """Map a competitor's chain-size signal to one of four affiliation
    bands. ``chain_size`` is the source of truth: a credible signal
    (> 1 store) bands the competitor regardless of ``parent_brand_id``,
    because the parent pointer is frequently null even for national
    MSOs (e.g. Cookies, STIIIZY) where the store count is unambiguous.
    Only an unknown (None) or single-store (<= 1) chain_size reads as
    independent.
    """
    if chain_size is None or chain_size <= 1:
        return 'independent'
    if chain_size < _REGIONAL_MSO_MIN:
        return 'small_chain'
    if chain_size < _NATIONAL_MSO_MIN:
        return 'regional_mso'
    return 'national_mso'


def chain_affiliation_label(slug: ChainAffiliationSlug) -> str:
    """User-facing label for the leaderboard column."""
    return {
        'independent': 'Independent',
        'small_chain': 'Small chain',
        'regional_mso': 'Regional MSO',
        'national_mso': 'National MSO',
    }[slug]
