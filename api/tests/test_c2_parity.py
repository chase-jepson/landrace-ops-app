"""Freeze the C2 product contract (FLAT D-24).

This test is the breakwater against the product shape silently drifting.
The fixture lives at ``api/tests/fixtures/c2_product_contract.json``.
"""
import json
from pathlib import Path

FIXTURE = Path(__file__).parent / 'fixtures' / 'c2_product_contract.json'


def test_c2_product_contract_flat_keys_only(client, db_pool):
    fixture = json.loads(FIXTURE.read_text())
    # Empty catalog path — rely on the Pydantic schema as source of truth.
    db_pool.conn.fetch_rows = []
    response = client.get('/api/products?limit=1')
    assert response.status_code == 200
    items = response.json()['data']
    if items:
        schema_keys = set(items[0].keys())
    else:
        from api.schemas import ProductOut
        schema_keys = set(ProductOut.model_fields.keys())

    expected = set(fixture['expected_keys'])
    forbidden = set(fixture['forbidden_keys'])

    missing = expected - schema_keys
    leaked = schema_keys & forbidden

    assert not missing, f'C2 contract missing keys: {missing}'
    assert not leaked, f'C2 contract leaked forbidden keys: {leaked}'


def test_c2_expected_keys_are_pydantic_fields():
    """Schema source-of-truth check — every expected key is a ProductOut field."""
    from api.schemas import ProductOut

    fixture = json.loads(FIXTURE.read_text())
    schema_keys = set(ProductOut.model_fields.keys())
    for key in fixture['expected_keys']:
        assert key in schema_keys, f'expected key missing from schema: {key}'
