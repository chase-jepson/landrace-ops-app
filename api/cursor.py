"""Opaque cursor encoding for keyset pagination (RESEARCH Pattern 4).

A cursor is a base64url-encoded JSON object of the last row's sort values,
e.g. ``{"name": "Blue Dream", "id": "abc123"}``. The client treats it as
opaque and sends it back on the next request. Padding is stripped on encode
and tolerated on decode.
"""
from __future__ import annotations

import base64
import json
from typing import Any


def encode_cursor(row: dict[str, Any]) -> str:
    """Serialize a sort-tuple dict into a padding-free base64url token."""
    payload = json.dumps(row, separators=(',', ':'), sort_keys=True).encode('utf-8')
    return base64.urlsafe_b64encode(payload).decode('ascii').rstrip('=')


def decode_cursor(token: str) -> dict[str, Any]:
    """Reverse of ``encode_cursor``. Accepts padded and unpadded inputs."""
    pad = '=' * (-len(token) % 4)
    payload = base64.urlsafe_b64decode(token + pad)
    return json.loads(payload)
