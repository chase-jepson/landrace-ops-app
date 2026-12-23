"""Tests for scripts/score_dispensaries.py (#357 batch pre-scoring).

Behaviours covered:
  1. main() requires either --bbox or --all (argparse error otherwise).
  2. _score_one_target rounds the engine's overall_score and writes it, and
     skips (no write) when the target has no usable menu.

The menu read + score internals are mocked so nothing touches a real DB or file.
"""
from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

import pytest

from scripts.score_dispensaries import TargetRow, _score_one_target, main
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _target(**o) -> TargetRow:
    d = dict(
        id="d1", name="Test Dispensary", menu_url="local://test.csv", latitude=34.0, longitude=-118.5,
    )
    d.update(o)
    return TargetRow(**d)


def _menu(dispensary_id: str, n_products: int = 1) -> NormalizedMenu:
    products = tuple(
        NormalizedProduct(
            id=f"p{i}", name=f"Flower {i}", brand="B", category="flower",
            size="3.5g", price_cents=4500, thc_pct=24.0,
            description="desc", image_url="https://x/i.jpg", in_stock=True,
        )
        for i in range(n_products)
    )
    return NormalizedMenu(
        dispensary_id=dispensary_id, source="csv",
        read_at=datetime(2026, 5, 21, tzinfo=timezone.utc), products=products,
    )


def test_main_requires_bbox_or_all():
    with pytest.raises(SystemExit):
        main([])  # neither --bbox nor --all -> argparse error


@pytest.mark.asyncio
async def test_score_one_target_rounds_and_writes():
    pool = object()
    target = _target()

    class _Result:
        overall_score = 72.6

    with (
        patch("scripts.score_dispensaries.select_nearest", new=AsyncMock(return_value=[])),
        patch("scripts.score_dispensaries._read_menu", return_value=_menu("d1", 12)),
        patch("scripts.score_dispensaries.score_engine_run", return_value=_Result()),
        patch("scripts.score_dispensaries.asyncpg") as mock_pg,
    ):
        # Capture the UPDATE write via a fake acquired connection.
        conn = AsyncMock()
        acquired = AsyncMock()
        acquired.__aenter__.return_value = conn
        # pool.acquire() is sync-returning-an-async-cm in asyncpg; emulate it.
        class _Pool:
            def acquire(self_):
                return acquired
        score = await _score_one_target(
            _Pool(), target, neighbors=10, dry_run=False
        )

    assert score == 73  # 72.6 rounded
    conn.execute.assert_awaited_once()
    args = conn.execute.await_args.args
    assert "UPDATE dispensaries" in args[0]
    assert args[1] == "d1"
    assert args[2] == 73


@pytest.mark.asyncio
async def test_score_one_target_skips_when_target_has_no_menu():
    target = _target()
    with (
        patch("scripts.score_dispensaries.select_nearest", new=AsyncMock(return_value=[])),
        patch("scripts.score_dispensaries._read_menu", return_value=None),
    ):
        score = await _score_one_target(
            object(), target, neighbors=10, dry_run=False
        )
    assert score is None  # no menu -> no score, no write


@pytest.mark.asyncio
async def test_score_one_target_skips_thin_menu():
    # A near-empty menu must not store a junk low score - this
    # is the case that the floor guards against.
    target = _target()
    with (
        patch("scripts.score_dispensaries.select_nearest", new=AsyncMock(return_value=[])),
        patch("scripts.score_dispensaries._read_menu", return_value=_menu("d1", 2)),
    ):
        score = await _score_one_target(
            object(), target,
            neighbors=10, dry_run=False, min_products=8,
        )
    assert score is None  # 2 products < floor -> skipped, no write
