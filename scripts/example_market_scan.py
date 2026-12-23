"""Run a market scan on the menu CSV files in one folder. No network.

    python scripts/example_market_scan.py                   # the example home store
    python scripts/example_market_scan.py --home my-store   # my-store.csv is home
    python scripts/example_market_scan.py --seed-db         # also add the stores
                                                            # to DATABASE_URL

The folder is ``LOCAL_MENU_DIR``, or ``examples/menus`` when that is not set.
One file is the home store; the others are its competitors. The scan uses the
app's own menu import and scoring engine. README.md lists the CSV columns.

``--seed-db`` adds each store to a local database with a ``local://`` menu URL,
so the web app can find it. Start the API with the same ``LOCAL_MENU_DIR``. The
script refuses any database that is not on this machine.
"""
from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.services.menu_ingest.local_menu import (  # noqa: E402
    LOCAL_MENU_DIR_ENV,
    MenuError,
    is_menu_file_name,
    load_menu_csv,
)
from api.services.scoring.engine import run as score_engine_run  # noqa: E402
from api.services.scoring.improvements import generate_cards  # noqa: E402
from api.services.scoring.types import NormalizedMenu  # noqa: E402

EXAMPLE_MENUS = ROOT / 'examples' / 'menus'
EXAMPLE_HOME = 'example-home'
# An open-ocean point, so no added store sits on a real address.
BASE_LAT, BASE_LON = 30.0, -140.0
STORE_SPACING_DEG = 0.01


def store_name(store_id: str) -> str:
    return store_id.replace('-', ' ').title()


def load_menus(folder: Path, home_id: str) -> dict[str, NormalizedMenu]:
    paths = sorted(folder.glob('*.csv'))
    if not paths:
        raise SystemExit(f'No .csv files in {folder}')
    for path in paths:
        if not is_menu_file_name(path.name):
            raise SystemExit(
                f'Rename {path.name}: use lowercase letters, digits and hyphens, '
                'for example my-store.csv.'
            )
    menus: dict[str, NormalizedMenu] = {}
    for path in paths:
        try:
            menus[path.stem] = load_menu_csv(path)
        except MenuError as error:
            if path.stem == home_id:
                raise SystemExit(str(error)) from error
            print(f'Skipped a competitor. {error}\n', file=sys.stderr)
    return menus


def scan(menus: dict[str, NormalizedMenu], home_id: str) -> None:
    if home_id not in menus:
        raise SystemExit(f'No {home_id}.csv in the menus folder. Found: {", ".join(menus)}')
    home = menus[home_id]
    cohort = [menu for store_id, menu in menus.items() if store_id != home_id]
    result = score_engine_run(home, cohort, git_sha='example')

    print(f'{store_name(home_id)}: {len(home.products)} products, '
          f'{len(cohort)} competitors')
    print(f'Overall score: {result.overall_score:.1f} / 100\n')
    for dimension, score in result.normalized.items():
        print(f'  {dimension:26s}{score:6.1f}')

    board = [(home_id, result.overall_score)]
    board += [(c.dispensary_id, c.overall_score) for c in result.competitor_scores]
    print('\nLeaderboard')
    ranked = sorted(board, key=lambda row: row[1], reverse=True)
    for rank, (store_id, score) in enumerate(ranked, start=1):
        print(f'  {rank:2d}. {store_name(store_id):20s}{score:6.1f}')

    print('\nTop actions')
    for card in generate_cards(result, home, cohort)[:3]:
        print(f'  - {card["title"]}')


async def seed_db(dsn: str, store_ids: list[str]) -> None:
    import asyncpg

    if urlparse(dsn).hostname not in ('localhost', '127.0.0.1', '::1'):
        raise SystemExit('Refusing to seed: DATABASE_URL is not on this machine.')
    conn = await asyncpg.connect(dsn, statement_cache_size=0)
    try:
        for i, store_id in enumerate(store_ids):
            await conn.execute(
                '''
                insert into public.dispensaries
                    (id, name, city, state, latitude, longitude, menu_url)
                values ($1, $2, 'Example City', 'CA', $3, $4, $5)
                on conflict (id) do update set menu_url = excluded.menu_url
                ''',
                store_id, store_name(store_id),
                BASE_LAT + i * STORE_SPACING_DEG, BASE_LON, f'local://{store_id}.csv',
            )
    finally:
        await conn.close()
    print(f'\n{len(store_ids)} stores are in the database.')


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--home', default=EXAMPLE_HOME, help='home menu file, without .csv')
    parser.add_argument('--seed-db', action='store_true')
    args = parser.parse_args()
    home_id = args.home.removesuffix('.csv')
    menus = load_menus(Path(os.environ.get(LOCAL_MENU_DIR_ENV) or EXAMPLE_MENUS), home_id)
    scan(menus, home_id)
    if args.seed_db:
        dsn = os.environ.get('DATABASE_URL')
        if not dsn:
            raise SystemExit('Set DATABASE_URL first.')
        asyncio.run(seed_db(dsn, list(menus)))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
