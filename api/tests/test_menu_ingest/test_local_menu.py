"""A store's menu comes from a CSV file in the menus folder."""
from __future__ import annotations

from pathlib import Path

import pytest

from api.services.menu_ingest.local_menu import MenuError, read_local_menu

EXAMPLE_MENUS = Path(__file__).resolve().parents[3] / 'examples' / 'menus'


@pytest.fixture
def menus(tmp_path, monkeypatch):
    """A menus folder, and a function that writes one CSV into it."""
    monkeypatch.setenv('LOCAL_MENU_DIR', str(tmp_path))

    def write(name: str, text: str) -> None:
        (tmp_path / name).write_text(text)

    return write


def test_reads_example_menu(monkeypatch):
    monkeypatch.setenv('LOCAL_MENU_DIR', str(EXAMPLE_MENUS))
    menu = read_local_menu('local://example-home.csv')
    assert menu.dispensary_id == 'example-home'
    assert len(menu.products) == 70
    assert all(p.name and p.price_cents and p.category != 'other' for p in menu.products)


def test_reads_a_visitors_own_file(menus):
    menus('my-store.csv', (
        'Item Name,Product Type,Retail Price,Brand Name,Weight,THC %,Photo URL\n'
        'Blue Dream,Flower,$45.00,Acme,3.5 g,24.5%,https://example.com/a.jpg\n'
        'No Price,Flower,,Acme,1g,,\n'
        'Gummies,Edibles,18,Acme,100mg,,\n'
    ))
    menu = read_local_menu('local://my-store.csv')
    assert [p.name for p in menu.products] == ['Blue Dream', 'Gummies']
    first = menu.products[0]
    assert (first.category, first.price_cents, first.size) == ('flower', 4500, '3.5g')
    assert (first.brand, first.thc_pct) == ('Acme', 24.5)
    assert first.image_url == 'https://example.com/a.jpg'


def test_edited_file_is_read_again(menus):
    menus('my-store.csv', 'Name,Category,Price\nA,Flower,10\n')
    read_local_menu('local://my-store.csv')
    menus('my-store.csv', 'Name,Category,Price\nA,Flower,12\n')
    assert read_local_menu('local://my-store.csv').products[0].price_cents == 1200


def test_error_names_the_file_and_the_columns_to_fix(menus):
    menus('my-store.csv', 'Name,Price,Retail Price\nA,10,12\n')
    with pytest.raises(MenuError) as error:
        read_local_menu('local://my-store.csv')
    message = str(error.value)
    assert message.startswith('my-store.csv: ')
    assert 'category (no column fits)' in message
    assert 'price (more than one column fits: Price, Retail Price)' in message


def test_file_without_usable_rows_is_an_error(menus):
    menus('my-store.csv', 'Name,Category,Price\nA,Flower,\n')
    with pytest.raises(MenuError, match='no row has a name, a category and a price'):
        read_local_menu('local://my-store.csv')


def test_needs_the_menus_folder_setting(monkeypatch):
    monkeypatch.delenv('LOCAL_MENU_DIR', raising=False)
    with pytest.raises(MenuError, match='LOCAL_MENU_DIR is not set'):
        read_local_menu('local://example-home.csv')


@pytest.mark.parametrize('url', [
    'local://..',
    'local:///etc/passwd',
    'local://%2e%2e%2fsecret.csv',
    'local://notes.txt',
    'local://my-store.csv%0a',
    'https://example.com/menu',
    'my-store.csv',
])
def test_accepts_only_plain_csv_names(menus, url):
    with pytest.raises(MenuError, match='must look like local://my-store.csv'):
        read_local_menu(url)


def test_missing_file(menus):
    with pytest.raises(MenuError, match='Menu file not found: no-such-store.csv'):
        read_local_menu('local://no-such-store.csv')
