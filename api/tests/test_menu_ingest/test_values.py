"""Size and price text from a menu row."""
from __future__ import annotations

import pytest

from api.services.menu_ingest.values import canonicalize_size, parse_price_cents


@pytest.mark.parametrize('raw,cat,expected', [
    ('3.5g', 'flower', '3.5g'),
    ('3.5 g', 'flower', '3.5g'),
    ('3.5 grams', 'flower', '3.5g'),
    ('1g', 'flower', '1g'),
    ('1 gram', 'flower', '1g'),
    ('500mg', 'flower', '0.5g'),
    ('100mg', 'edible', '100mg'),
    ('10pk', 'preroll', '10pk'),
    ('10 pack', 'preroll', '10pk'),
    (None, 'flower', None),
    ('weird', 'flower', None),
])
def test_canonicalize_size(raw, cat, expected):
    assert canonicalize_size(raw, cat) == expected


@pytest.mark.parametrize('raw,expected', [
    ('$45.00', 4500),
    ('45.00', 4500),
    ('45', 4500),
    ('$1,234.56', 123456),
    ('', None),
    (None, None),
    ('—', None),
    ('N/A', None),
    (45.00, 4500),
    (45, 4500),
])
def test_parse_price_cents(raw, expected):
    assert parse_price_cents(raw) == expected
