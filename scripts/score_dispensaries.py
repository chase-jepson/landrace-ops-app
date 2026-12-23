"""Batch pre-scoring of dispensary menus for the homepage map (#357).

Computes a Market Scan overall score per dispensary and stores it on
`dispensaries.last_score` (+ `last_score_date`) so the homepage map (#356) can
render a real number on each dot without recomputing per page load.

Design:
  - Menus come from the CSV files in LOCAL_MENU_DIR, by each store's menu_url.
  - Each dispensary is scored against its ~10 nearest neighbors (the same
    cohort the paid Market Scan uses, via `selection.select_nearest`), so the
    stored number is stable + locally meaningful under any map viewport.
  - Reuses the Market Scan menu import and scoring engine. It never touches
    `comparison_runs*` - those are user-initiated only.

Usage:
    source .env.local.sh
    # Santa Monica-ish viewport, first 20 stores, dry run:
    .venv/bin/python -m scripts.score_dispensaries \\
        --bbox 33.98,-118.52,34.05,-118.42 --limit 20 --dry-run
    # Re-score everything stale (the eventual scheduled refresh):
    .venv/bin/python -m scripts.score_dispensaries --all --stale-after 168
"""
from __future__ import annotations

import argparse
import asyncio
import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import asyncpg

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.services.menu_ingest.local_menu import MenuError, read_local_menu  # noqa: E402
from api.services.scoring.engine import run as score_engine_run  # noqa: E402
from api.services.scoring.types import NormalizedMenu  # noqa: E402
from api.services.selection.competitors import select_nearest  # noqa: E402

DEFAULT_NEIGHBORS = 10
# A real dispensary menu has dozens to hundreds of products. A menu with a
# handful gives a junk (usually very low) score. Below this floor we skip
# storing rather than show a misleading dot on the homepage map (#356/#357).
DEFAULT_MIN_PRODUCTS = 8


@dataclass(frozen=True)
class TargetRow:
    id: str
    name: str
    menu_url: str | None
    latitude: float
    longitude: float


# Targets: scoreable dispensaries with coordinates + a usable menu URL, honoring
# the bbox / staleness / limit filters. `last_score_date` drives resumability.
_TARGETS_SQL = '''
SELECT id, name, menu_url, latitude, longitude
FROM dispensaries
WHERE latitude IS NOT NULL
  AND longitude IS NOT NULL
  AND type IS DISTINCT FROM 'delivery'
  AND menu_url IS NOT NULL
  AND ($1::float8 IS NULL OR latitude  BETWEEN $1 AND $3)
  AND ($2::float8 IS NULL OR longitude BETWEEN $2 AND $4)
  AND (
    $5::boolean                                  -- --force: ignore freshness
    OR last_score_date IS NULL                   -- never scored
    OR last_score_date < now() - ($6 || ' hours')::interval  -- stale
  )
ORDER BY last_score_date ASC NULLS FIRST, id
LIMIT $7
'''


async def _load_targets(pool: asyncpg.Pool, args: argparse.Namespace) -> list[TargetRow]:
    lat_min = lon_min = lat_max = lon_max = None
    if args.bbox:
        lat_min, lon_min, lat_max, lon_max = (float(x) for x in args.bbox.split(','))
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            _TARGETS_SQL,
            lat_min, lon_min, lat_max, lon_max,
            bool(args.force), str(args.stale_after), args.limit,
        )
    return [
        TargetRow(
            id=r['id'], name=r['name'],
            menu_url=r['menu_url'],
            latitude=float(r['latitude']), longitude=float(r['longitude']),
        )
        for r in rows
    ]


def _read_menu(name: str, menu_url: str | None) -> NormalizedMenu | None:
    """Read one store's menu (target or neighbor); None if it has no usable one."""
    if not menu_url:
        return None
    try:
        return read_local_menu(menu_url)
    except MenuError as exc:
        print(f'  ! menu failed for {name}: {exc}', file=sys.stderr)
        return None


async def _score_one_target(
    pool: asyncpg.Pool,
    target: TargetRow,
    *,
    neighbors: int,
    dry_run: bool,
    min_products: int = DEFAULT_MIN_PRODUCTS,
) -> int | None:
    """Read target + nearest neighbor menus, score, persist last_score. Returns the
    stored score, or None if it couldn't be scored (no usable menu)."""
    cohort_rows = await select_nearest(pool, target.id, limit=neighbors)
    target_menu = _read_menu(target.name, target.menu_url)
    if target_menu is None:
        print(f'  - skip {target.name}: no usable menu')
        return None
    if len(target_menu.products) < min_products:
        print(
            f'  - skip {target.name}: only {len(target_menu.products)} products '
            f'(< {min_products}); likely an incomplete menu'
        )
        return None

    cohort_menus = [_read_menu(c.name, c.menu_url) for c in cohort_rows]
    cohort = [m for m in cohort_menus if m]

    # Scoring is pure Python; an empty/size-1 cohort falls back to raw scores
    # (engine handles std-zero), so we always produce a number.
    result = score_engine_run(target_menu, cohort=cohort)
    score = round(result.overall_score)

    if dry_run:
        print(f'  = {target.name}: score={score} (cohort={len(cohort)}) [dry-run, not written]')
        return score

    async with pool.acquire() as conn:
        await conn.execute(
            'UPDATE dispensaries SET last_score = $2, last_score_date = now() WHERE id = $1',
            target.id, score,
        )
    print(f'  + {target.name}: score={score} (cohort={len(cohort)})')
    return score


def _ensure_git_sha() -> None:
    """rubric_version() requires GIT_SHA; auto-set from HEAD for dev runs."""
    if os.environ.get('GIT_SHA'):
        return
    try:
        sha = subprocess.check_output(
            ['git', 'rev-parse', '--short=10', 'HEAD'], cwd=ROOT
        ).decode().strip()
        os.environ['GIT_SHA'] = sha
        print(f'GIT_SHA auto-set from HEAD: {sha}')
    except Exception as exc:
        print(f'WARN: could not auto-set GIT_SHA: {exc}', file=sys.stderr)


async def run(args: argparse.Namespace) -> int:
    _ensure_git_sha()
    dsn = os.environ.get('SUPABASE_POOLER_URL') or os.environ.get('DATABASE_URL')
    if not dsn:
        print('SUPABASE_POOLER_URL (or DATABASE_URL) must be set', file=sys.stderr)
        return 1

    pool = await asyncpg.create_pool(dsn, statement_cache_size=0, min_size=1, max_size=4)
    try:
        targets = await _load_targets(pool, args)
        print(f'{len(targets)} target dispensaries to score'
              f'{" [dry-run]" if args.dry_run else ""}.')
        scored = 0
        for i, t in enumerate(targets, 1):
            print(f'[{i}/{len(targets)}] {t.name}')
            s = await _score_one_target(
                pool, t, neighbors=args.neighbors,
                dry_run=args.dry_run, min_products=args.min_products,
            )
            if s is not None:
                scored += 1
        print(f'Done. Scored {scored}/{len(targets)}.')
        return 0
    finally:
        await pool.close()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--bbox', default=None,
                   help='lat_min,lon_min,lat_max,lon_max - only score within this box.')
    p.add_argument('--all', action='store_true',
                   help='Score every eligible dispensary (subject to --stale-after).')
    p.add_argument('--limit', type=int, default=50, help='Max targets this run.')
    p.add_argument('--min-products', type=int, default=DEFAULT_MIN_PRODUCTS,
                   help='Skip storing a score when the menu has fewer products.')
    p.add_argument('--neighbors', type=int, default=DEFAULT_NEIGHBORS,
                   help='Cohort size (nearest neighbors).')
    p.add_argument('--stale-after', type=int, default=168,
                   help='Re-score rows older than this many hours (default 168 = 7d).')
    p.add_argument('--force', action='store_true',
                   help='Re-score even fresh rows.')
    p.add_argument('--dry-run', action='store_true',
                   help='Score but do not write last_score.')
    args = p.parse_args(argv)
    if not args.bbox and not args.all:
        p.error('pass --bbox <box> or --all')
    return asyncio.run(run(args))


if __name__ == '__main__':
    raise SystemExit(main())
