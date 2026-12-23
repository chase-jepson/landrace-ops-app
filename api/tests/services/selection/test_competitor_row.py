"""Issue #327: trade_area_type plumbed through CompetitorRow.

The schema add ships with the editorial classification column. We
guarantee here that the dataclass accepts the value and falls back to
None on legacy callers so the leaderboard FE hides the badge when the
dispensary hasn't been classified yet.
"""
from __future__ import annotations

import pytest

from api.services.selection.competitors import CompetitorRow


def test_competitor_row_defaults_trade_area_type_to_none() -> None:
    """Legacy callers that don't pass trade_area_type get None - the
    leaderboard FE checks truthiness on the field so None hides the
    badge.
    """
    row = CompetitorRow(
        id='d1', name='Test',
        menu_url=None,
        latitude=40.0, longitude=-74.0, miles=5.0,
        parent_brand_id=None,
    )
    assert row.trade_area_type is None


def test_competitor_row_accepts_all_classified_values() -> None:
    """Every value allowed by the migration's check constraint round-
    trips through the dataclass without coercion.
    """
    for value in ('urban', 'suburban_arterial', 'corridor', 'tourism'):
        row = CompetitorRow(
            id='d1', name='Test',
            menu_url=None,
            latitude=40.0, longitude=-74.0, miles=5.0,
            parent_brand_id=None,
            trade_area_type=value,
        )
        assert row.trade_area_type == value


def test_competitor_row_is_immutable() -> None:
    """Issue #327: trade_area_type is editorial - the dataclass stays
    frozen so a caller can't accidentally mutate it mid-pipeline.
    """
    row = CompetitorRow(
        id='d1', name='Test',
        menu_url=None,
        latitude=40.0, longitude=-74.0, miles=5.0,
        parent_brand_id=None,
        trade_area_type='urban',
    )
    with pytest.raises((AttributeError, TypeError)):
        row.trade_area_type = 'tourism'  # type: ignore[misc]
