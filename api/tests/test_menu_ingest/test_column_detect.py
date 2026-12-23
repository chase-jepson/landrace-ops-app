"""Tests for matching menu CSV columns to the menu fields."""
from __future__ import annotations

import re
from pathlib import Path

import pytest

from api.services.menu_ingest.canonical import CANONICAL_FIELDS, Mapping
from api.services.menu_ingest.column_detect import (
    auto_detect,
    find_candidates,
    required_fields_error,
)


def _matched(headers: list[str]) -> dict[str, str]:
    return {m.canonical: m.source_header for m in auto_detect(headers) if m.source_header}


def test_every_field_matches_its_own_name():
    headers = ['Name', 'Price', 'Category', 'Brand', 'Size', 'Strain',
               'THC', 'CBD', 'Description', 'Image']
    assert _matched(headers) == dict(zip(CANONICAL_FIELDS, headers))


@pytest.mark.parametrize(('header', 'field'), [
    ('Product Name', 'name'),
    ('item_name', 'name'),
    ('Product', 'name'),
    ('productName', 'name'),
    ('Retail Price', 'price'),
    ('PRICE ($)', 'price'),
    ('Unit Price (USD)', 'price'),
    ('Product Type', 'category'),
    ('Brand Name', 'brand'),
    ('net-weight', 'size'),
    ('Strain Name', 'strain'),
    ('THC %', 'thc'),
    ('Total CBD', 'cbd'),
    ('Product Description', 'description'),
    ('Photo URL', 'image_url'),
])
def test_common_wording_matches_one_field_only(header, field):
    assert _matched([header]) == {field: header}


@pytest.mark.parametrize('header', [
    'Cost', 'Unit Cost', 'Wholesale Price', 'Sale Price', 'Medical Price', 'Price Tier',
    'Type', 'Strain Type', 'Subcategory', 'Sub Category',
    'Store Name', 'Product ID', 'SKU', 'Item',
    'Qty', 'Quantity', 'Unit', 'THC mg', 'THCA', '', '%',
])
def test_uncertain_header_is_not_matched(header):
    assert _matched([header]) == {}


def test_two_plausible_price_columns_are_not_guessed():
    headers = ['Name', 'Category', 'Price', 'Retail Price']
    assert 'price' not in _matched(headers)
    assert find_candidates(headers)['price'] == ['Price', 'Retail Price']


def test_repeated_header_is_not_guessed():
    assert 'price' not in _matched(['Name', 'Category', 'Price', 'Price'])


def test_field_word_beats_a_looser_name():
    assert _matched(['Product', 'Product Name', 'Product Type', 'Category']) == {
        'name': 'Product Name',
        'category': 'Category',
    }


def test_every_field_is_returned_even_without_a_match():
    assert auto_detect(['foo', 'bar']) == [Mapping(f, None, 0.0) for f in CANONICAL_FIELDS]


def test_no_error_when_every_required_field_has_one_column():
    assert required_fields_error(['Name', 'Category', 'Price']) is None


def test_error_names_missing_and_tied_required_fields():
    message = required_fields_error(['Name', 'Type', 'Price', 'Retail Price'])
    assert 'category (no column fits)' in message
    assert 'price (more than one column fits: Price, Retail Price)' in message
    assert 'name (' not in message


def _readme_columns() -> list[tuple[str, str]]:
    """(field, accepted column name) pairs from the table in README.md."""
    readme = (Path(__file__).resolve().parents[3] / 'README.md').read_text()
    table = readme.split('| Column | Required | Also accepted |')[1].split('\n\n')[0]
    rows = [re.findall(r'`([^`]+)`', line) for line in table.splitlines()]
    return [
        (names[0].lower().replace(' ', '_'), name) for names in rows if names for name in names
    ]


def test_readme_lists_every_field_and_each_name_works():
    columns = _readme_columns()
    assert {field for field, _ in columns} == set(CANONICAL_FIELDS)
    for field, name in columns:
        assert _matched([name]) == {field: name}
