"""Cursor base64 round-trip + edge case tests.

Pattern 4 (RESEARCH.md): cursor is a base64url-encoded JSON blob of the last
row's sort values. Must survive with and without padding so clients that
strip or add `=` characters still decode.
"""
from api.cursor import encode_cursor, decode_cursor


def test_round_trip_simple():
    row = {'name': 'Blue Dream', 'id': 'abc123'}
    token = encode_cursor(row)
    assert isinstance(token, str)
    assert '=' not in token  # padding stripped
    assert decode_cursor(token) == row


def test_round_trip_with_special_chars():
    row = {'name': "Grandma's Example Banner #1 / limited", 'id': 'id-with-slash/+='}
    token = encode_cursor(row)
    assert decode_cursor(token) == row


def test_decode_handles_missing_padding():
    # Encode, strip padding (already stripped by encode_cursor), decode
    row = {'name': 'x', 'id': 'y'}
    token = encode_cursor(row)
    assert decode_cursor(token) == row


def test_decode_handles_extra_padding():
    # Some clients may re-add padding; decoder must tolerate it
    row = {'name': 'x', 'id': 'y'}
    token = encode_cursor(row) + '=='
    assert decode_cursor(token) == row
