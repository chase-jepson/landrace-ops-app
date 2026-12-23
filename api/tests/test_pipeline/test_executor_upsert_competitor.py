"""Tests for `_upsert_competitor_row` (issue #50).

The pipeline writes a row to `comparison_run_competitors` per competitor.
Pre-#50 the writeback never set `product_count`, so admin debugging and
leaderboard rendering had to reach into the menu blob to compute it.
0eeb41b added the column to the upsert; these tests pin the contract so
nobody silently regresses it.
"""
from __future__ import annotations

import pytest

from api.services.pipeline.executor import _upsert_competitor_row
from api.services.selection.competitors import CompetitorRow


def _row(comp_id: str = "comp-1") -> CompetitorRow:
    return CompetitorRow(
        id=comp_id,
        name="Test Store",
        menu_url=None,
        latitude=33.7,
        longitude=-118.1,
        miles=2.4,
        parent_brand_id=None,
    )


@pytest.mark.asyncio
async def test_ok_upsert_sets_product_count(fake_pool):
    await _upsert_competitor_row(
        fake_pool,
        run_id="run-abc",
        comp=_row("comp-1"),
        rank=1,
        status="ok",
        err=None,
        product_count=125,
    )

    inserts = [
        e for e in fake_pool.conn.sql_log
        if "INSERT INTO comparison_run_competitors" in e[0]
    ]
    assert len(inserts) == 1
    sql, args = inserts[0]
    # Layout: ($1 run_id, $2 dispensary_id, $3 distance_miles, $4 rank,
    # $5 menu_status, $6 last_error, $7 product_count) — note that
    # menu_read_at is now() so it does NOT bind a positional arg.
    assert args[0] == "run-abc"
    assert args[1] == "comp-1"
    assert args[4] == "ok"
    assert args[6] == 125
    # The ON CONFLICT branch must also propagate product_count or retried
    # runs will silently keep stale 0s.
    assert "product_count = EXCLUDED.product_count" in sql


@pytest.mark.asyncio
async def test_error_upsert_defaults_product_count_to_zero(fake_pool):
    await _upsert_competitor_row(
        fake_pool,
        run_id="run-abc",
        comp=_row("comp-2"),
        rank=2,
        status="error",
        err="timeout",
    )

    inserts = [
        e for e in fake_pool.conn.sql_log
        if "INSERT INTO comparison_run_competitors" in e[0]
    ]
    assert len(inserts) == 1
    _sql, args = inserts[0]
    assert args[4] == "error"
    assert args[5] == "timeout"
    assert args[6] == 0


@pytest.mark.asyncio
async def test_thin_menu_upsert_records_actual_count(fake_pool):
    # #46's thin_menu status is the canonical use case: status != ok but
    # we still want the count for forensic value (per #50 motivation).
    await _upsert_competitor_row(
        fake_pool,
        run_id="run-abc",
        comp=_row("comp-3"),
        rank=3,
        status="thin_menu",
        err=None,
        product_count=12,
    )

    inserts = [
        e for e in fake_pool.conn.sql_log
        if "INSERT INTO comparison_run_competitors" in e[0]
    ]
    _sql, args = inserts[0]
    assert args[4] == "thin_menu"
    assert args[6] == 12
