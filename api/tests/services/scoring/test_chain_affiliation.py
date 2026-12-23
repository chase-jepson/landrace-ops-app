"""Issue #315: chain-affiliation classifier.

The leaderboard used to treat regional chains and MSOs as peer-equivalent
to independents. The new classifier maps competitors to one of four
affiliation bands so the FE can render the right badge and the copy
generators can frame chain-vs-independent strategy correctly.
"""
from __future__ import annotations

import pytest

from api.services.scoring.chain_affiliation import (
    chain_affiliation_label,
    classify_chain_affiliation,
)


class TestClassifyChainAffiliation:
    def test_independent_when_parent_brand_id_is_none(self) -> None:
        assert classify_chain_affiliation(
            parent_brand_id=None, chain_size=1,
        ) == 'independent'

    def test_independent_when_parent_brand_present_but_size_one(self) -> None:
        """Defensive: stale brand pointer on a one-store operator. Still
        independent in spirit."""
        assert classify_chain_affiliation(
            parent_brand_id='b1', chain_size=1,
        ) == 'independent'

    def test_independent_when_chain_size_none(self) -> None:
        """Unknown chain_size signal - no credible chain evidence, so
        independent regardless of the (also missing) parent pointer."""
        assert classify_chain_affiliation(
            parent_brand_id=None, chain_size=None,
        ) == 'independent'

    def test_national_mso_when_parent_none_but_chain_size_large(self) -> None:
        """A store without a parent_brand_id can still belong to a chain. The
        band comes from chain_size, whatever the parent pointer says."""
        assert classify_chain_affiliation(
            parent_brand_id=None, chain_size=100,
        ) == 'national_mso'
        assert classify_chain_affiliation(
            parent_brand_id=None, chain_size=30,
        ) == 'national_mso'

    def test_chain_size_bands_apply_without_parent_brand_id(self) -> None:
        """A null parent pointer no longer suppresses lower bands either."""
        assert classify_chain_affiliation(
            parent_brand_id=None, chain_size=3,
        ) == 'small_chain'
        assert classify_chain_affiliation(
            parent_brand_id=None, chain_size=10,
        ) == 'regional_mso'

    @pytest.mark.parametrize('size', [2, 3, 5])
    def test_small_chain_band(self, size: int) -> None:
        assert classify_chain_affiliation(
            parent_brand_id='b1', chain_size=size,
        ) == 'small_chain'

    @pytest.mark.parametrize('size', [6, 10, 20])
    def test_regional_mso_band(self, size: int) -> None:
        assert classify_chain_affiliation(
            parent_brand_id='b1', chain_size=size,
        ) == 'regional_mso'

    @pytest.mark.parametrize('size', [21, 100, 500])
    def test_national_mso_band(self, size: int) -> None:
        assert classify_chain_affiliation(
            parent_brand_id='b1', chain_size=size,
        ) == 'national_mso'

    def test_band_edges_are_inclusive_at_minimum(self) -> None:
        # The boundary between bands matters - 5 is the last small_chain,
        # 6 is the first regional_mso, 20 is the last regional_mso, 21
        # the first national_mso.
        assert classify_chain_affiliation(
            parent_brand_id='b', chain_size=5,
        ) == 'small_chain'
        assert classify_chain_affiliation(
            parent_brand_id='b', chain_size=6,
        ) == 'regional_mso'
        assert classify_chain_affiliation(
            parent_brand_id='b', chain_size=20,
        ) == 'regional_mso'
        assert classify_chain_affiliation(
            parent_brand_id='b', chain_size=21,
        ) == 'national_mso'


class TestChainAffiliationLabel:
    def test_independent_label(self) -> None:
        assert chain_affiliation_label('independent') == 'Independent'

    def test_small_chain_label(self) -> None:
        assert chain_affiliation_label('small_chain') == 'Small chain'

    def test_regional_mso_label(self) -> None:
        assert chain_affiliation_label('regional_mso') == 'Regional MSO'

    def test_national_mso_label(self) -> None:
        assert chain_affiliation_label('national_mso') == 'National MSO'
