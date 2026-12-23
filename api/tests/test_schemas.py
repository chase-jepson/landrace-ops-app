"""REQ-C2-01: Pydantic C2 contract tests (FLAT D-24 shape).

Fills Plan 28-01 Task 1b scaffolding. Tests lock:
- ProductOut flat field set per D-24 (brand_id + brand_name scalar pair,
  NOT nested brand: {id, name}); rejects unknown keys
- BrandOut per D-26; StrainOut per D-27; DispensaryOut per D-28
- PaginatedProducts envelope per D-17
- D-25 leak guard: `source` is not a valid key on ProductOut
"""
import pytest
from pydantic import ValidationError

from api.schemas import (
    BrandOut,
    DispensaryOut,
    PaginatedProducts,
    ProductOut,
    StrainOut,
)


def test_product_accepts_flat_d24():
    """D-24: product payload uses FLAT scalar FK pairs (brand_id + brand_name)."""
    p = ProductOut.model_validate({
        'id': 'p1',
        'name': 'Blue Dream 1/8',
        'brand_id': 'b1',
        'brand_name': 'Example Banner',
        'strain_id': 's1',
        'strain_name': 'Blue Dream',
        'category_id': 'c1',
        'category_name': 'Flower',
        'subcategory_id': 'sc1',
        'subcategory_name': 'Buds',
        'classification_id': 'cl1',
        'classification_name': 'Hybrid',
        'description': 'Sweet berry aroma',
        'image_url': 'https://cdn.landraceops.com/products/abc.jpg',
        'amount': '3.5',
        'uom': 'g',
        'attributes': [{'name': 'Relaxed', 'category': 'Effects'}],
        'cannabinoids': ['THC'],
        'concentrate_types': [],
    })
    assert p.brand_name == 'Example Banner'
    assert p.attributes[0].name == 'Relaxed'


def test_product_rejects_unknown_field_source():
    """D-25 leak guard: `source` (product_attribute_joins.source) MUST NOT be accepted."""
    with pytest.raises(ValidationError):
        ProductOut.model_validate({
            'id': 'p1',
            'name': 'X',
            'source': 'external_tag',  # forbidden internal column
        })


def test_product_rejects_nested_brand_key():
    """D-24 FLAT enforcement: nested `brand: {id, name}` object is NOT a valid shape."""
    with pytest.raises(ValidationError):
        ProductOut.model_validate({
            'id': 'p1',
            'name': 'X',
            'brand': {'id': 'b1', 'name': 'Example Banner'},  # nested object not allowed
        })


def test_product_minimal_valid():
    """ProductOut should tolerate minimal payload with only id + name (everything else nullable)."""
    p = ProductOut.model_validate({'id': 'p1', 'name': 'X'})
    assert p.brand_id is None
    assert p.attributes == []
    assert p.cannabinoids == []


def test_brand_accepts_d26():
    b = BrandOut.model_validate({
        'id': 'b1',
        'name': 'Example Banner',
        'description': 'West coast brand',
        'website': 'https://example-banner.example',
        'is_mso': True,
        'parent_brand_id': None,
        'parent_name': None,
        'logo_url': 'https://cdn.landraceops.com/brands/example-banner.jpg',
    })
    assert b.is_mso is True
    assert b.parent_brand_id is None


def test_strain_accepts_d27():
    s = StrainOut.model_validate({
        'id': 's1',
        'name': 'Blue Dream',
        'description': 'Sativa-dominant hybrid',
        'classification_name': 'Hybrid',
        'breeder_name': 'Sample Breeder',
        'terpenes': [{'name': 'Myrcene', 'percentage': 0.8}],
        'attributes': [{'name': 'Creative', 'category': 'Effects'}],
    })
    assert s.terpenes[0].name == 'Myrcene'
    assert s.terpenes[0].percentage == pytest.approx(0.8)


def test_dispensary_hours_shape_d28():
    d = DispensaryOut.model_validate({
        'id': 'd1',
        'name': 'Example Store',
        'type': 'retail',
        'license_type': 'rec',
        'address': '100 Example Street',
        'city': 'Springfield',
        'state': 'CA',
        'zip_code': '00000',
        'phone': '+1-555-555-0100',
        'website': 'https://example-store.example',
        'latitude': 30.0,
        'longitude': -140.0,
        'services': ['delivery', 'pickup'],
        'hours': {
            'mon': {'open': '09:00', 'close': '22:00'},
            'sun': {'open': '10:00', 'close': '21:00'},
        },
    })
    assert d.hours['mon'].open == '09:00'
    assert d.hours['sun'].close == '21:00'


def test_paginated_envelope_d17():
    empty = PaginatedProducts.model_validate({
        'data': [],
        'next_cursor': None,
        'has_more': False,
        'total': 0,
    })
    assert empty.has_more is False
    assert empty.total == 0

    one = PaginatedProducts.model_validate({
        'data': [{'id': 'p1', 'name': 'X'}],
        'next_cursor': 'abc',
        'has_more': True,
        'total': None,  # D-17: total MAY be null
    })
    assert one.next_cursor == 'abc'
    assert one.total is None


def test_paginated_envelope_rejects_nested_brand_in_items():
    """Envelope inherits ProductOut strictness: nested brand rejected even inside data[]."""
    with pytest.raises(ValidationError):
        PaginatedProducts.model_validate({
            'data': [{'id': 'p1', 'name': 'X', 'brand': {'id': 'b', 'name': 'c'}}],
            'has_more': False,
        })
