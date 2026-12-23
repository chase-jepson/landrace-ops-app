"""Tests for low-level write helpers in api.services.pipeline.executor.

api/01 M-2: ``_set_stage_ms`` previously used an ``assert`` to guard the
column allowlist. ``-O`` strips asserts, so the SQL-injection guard could
silently disappear. The helper now raises ``ValueError`` explicitly; this
test pins that path so a future change can't quietly demote it.
"""
from __future__ import annotations

import pytest

from api.services.pipeline import executor


@pytest.mark.asyncio
async def test_set_stage_ms_rejects_unknown_column_with_value_error(fake_pool) -> None:
    # Arrange
    bogus_column = 'read_ms; DROP TABLE comparison_runs--'

    # Act + Assert
    with pytest.raises(ValueError, match='unknown stage column'):
        await executor._set_stage_ms(fake_pool, 'run-1', bogus_column, 42)
    # The guard fires BEFORE any DB call, so the connection was never used.
    assert fake_pool.conn.last_sql is None


@pytest.mark.asyncio
async def test_set_stage_ms_accepts_allowlisted_columns(fake_pool) -> None:
    # Arrange + Act
    for column in ('read_ms', 'score_ms', 'render_ms'):
        fake_pool.conn.last_sql = None
        await executor._set_stage_ms(fake_pool, 'run-1', column, 100)

        # Assert — column got interpolated into the UPDATE without raising.
        assert fake_pool.conn.last_sql is not None
        assert column in fake_pool.conn.last_sql


# ---------------------------------------------------------------------------
# PR 2.5 (#214): top performer min-SKU filter. A 100-SKU vape-only store
# can rank at 100 on pricing competitiveness because the few overlapping
# SKUs all undercut the cohort. That's a sample-size artifact, not an
# operational benchmark, so we exclude sparse-menu competitors from the
# "top performer" callout.
# ---------------------------------------------------------------------------


def test_pick_top_performer_excludes_sparse_menu_competitors():
    # 5 competitors with the highest scorer (100) sitting at only 100 SKUs
    # and the 99-score runner-up sitting at 500 SKUs (above threshold).
    cohort = [
        (50.0, 'Aaa', 100),
        (80.0, 'Bbb', 250),
        (90.0, 'Ccc', 300),
        (99.0, 'Ddd', 500),
        (100.0, 'Eee', 100),  # ineligible: <200 SKUs
    ]
    top = executor._pick_top_performer(cohort)
    assert top is not None
    score, name, count = top
    assert name == 'Ddd', f'expected the 500-SKU 99-scorer, got {name}'
    assert score == 99.0
    assert count == 500


def test_pick_top_performer_returns_largest_eligible_when_thin_market():
    # Two competitors both above threshold, one above the other.
    cohort = [
        (60.0, 'Aaa', 250),
        (90.0, 'Bbb', 400),
    ]
    top = executor._pick_top_performer(cohort)
    assert top is not None
    assert top[1] == 'Bbb'


def test_pick_top_performer_falls_back_when_all_competitors_are_sparse():
    # Edge case: very small market where every competitor has <200 SKUs.
    # Better to surface the highest-scoring sparse competitor than show
    # nothing - the operator can still see the comparison even if the
    # benchmark is noisy.
    cohort = [
        (60.0, 'Aaa', 80),
        (90.0, 'Bbb', 110),
    ]
    top = executor._pick_top_performer(cohort)
    assert top is not None
    assert top[1] == 'Bbb'


def test_pick_top_performer_returns_none_for_empty_cohort():
    assert executor._pick_top_performer([]) is None
