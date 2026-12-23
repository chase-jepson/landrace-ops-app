"""Category text from a menu row to a scoring category."""
from __future__ import annotations

import pytest

from api.services.menu_ingest.categories import category_for


@pytest.mark.parametrize(('text', 'expected'), [
    ('Flower', 'flower'),
    ('BUDS', 'flower'),
    ('Pre-Rolls', 'preroll'),
    ('pre roll', 'preroll'),
    ('Prerolled', 'preroll'),
    ('Vape Cartridges', 'vape'),
    ('Edibles', 'edible'),
    ('Gummies', 'edible'),
    ('Cookies', 'edible'),
    ('Concentrates', 'concentrate'),
    ('Tinctures', 'tincture'),
    ('CBD Oil', 'tincture'),
    ('Topicals', 'topical'),
    ('Patches', 'topical'),
    ('Drinks', 'beverage'),
    ('Capsules', 'capsule'),
    ('Accessories', 'accessory'),
    ('Seeds', 'plant'),
])
def test_common_category_names(text, expected):
    assert category_for(text) == expected


@pytest.mark.parametrize(('text', 'expected'), [
    ('Live Resin Vape', 'vape'),
    ('Rosin Gummies', 'edible'),
    ('Infused Flower Joint', 'preroll'),
    ('Vape Batteries', 'accessory'),
    ('Hash Oil', 'concentrate'),
    ('Flower / Smalls', 'flower'),
])
def test_product_form_wins_when_words_disagree(text, expected):
    assert category_for(text) == expected


@pytest.mark.parametrize('text', [None, '', 'Widgets', 'Cartography', '123'])
def test_unknown_text_is_other(text):
    assert category_for(text) == 'other'
