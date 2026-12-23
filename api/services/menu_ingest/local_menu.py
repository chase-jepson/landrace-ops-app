"""Read a store's menu from a CSV file in the menus folder.

A store's ``menu_url`` is ``local://<file>.csv``. The file is read from the
folder in ``LOCAL_MENU_DIR``. Only plain ``.csv`` names inside that folder are
accepted. README.md lists the columns.
"""
from __future__ import annotations

import os
import re
from pathlib import Path
from urllib.parse import urlparse

from api.services.menu_ingest.column_detect import auto_detect, required_fields_error
from api.services.menu_ingest.csv_reader import read_csv
from api.services.menu_ingest.to_normalized import csv_rows_to_menu
from api.services.scoring.types import NormalizedMenu

LOCAL_SCHEME = 'local'
LOCAL_MENU_DIR_ENV = 'LOCAL_MENU_DIR'
_FILE_NAME_RE = re.compile(r'[a-z0-9][a-z0-9-]*\.csv')


class MenuError(ValueError):
    """The menu cannot be read. The message says why."""


def is_menu_file_name(name: str) -> bool:
    return _FILE_NAME_RE.fullmatch(name) is not None


def load_menu_csv(path: Path) -> NormalizedMenu:
    """Parse one menu CSV. The file name without ``.csv`` is the store id."""
    parsed = read_csv(path.read_bytes())
    headers = list(parsed.headers)
    problem = required_fields_error(headers)
    if problem:
        raise MenuError(f'{path.name}: {problem}')
    menu = csv_rows_to_menu(
        list(parsed.rows), auto_detect(headers), dispensary_id=path.stem,
    )
    if not menu.products:
        raise MenuError(f'{path.name}: no row has a name, a category and a price.')
    return menu


def read_local_menu(menu_url: str) -> NormalizedMenu:
    """Read the menu that a store's ``menu_url`` points to."""
    menu_dir = os.environ.get(LOCAL_MENU_DIR_ENV)
    if not menu_dir:
        raise MenuError(f'{LOCAL_MENU_DIR_ENV} is not set; cannot read {menu_url}')
    parsed = urlparse(menu_url)
    if parsed.scheme != LOCAL_SCHEME or not is_menu_file_name(parsed.netloc):
        raise MenuError(f'Menu URL must look like local://my-store.csv, not {menu_url}')
    path = Path(menu_dir) / parsed.netloc
    if not path.is_file():
        raise MenuError(f'Menu file not found: {parsed.netloc}')
    return load_menu_csv(path)
