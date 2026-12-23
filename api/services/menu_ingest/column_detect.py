"""Match menu CSV columns to the menu fields.

A header matches a field only when every word in it is expected for that field.
"Retail Price" is a price; "Wholesale Price" has an unexpected word, so it is
left alone. If two columns fit a field equally well, neither is chosen. A
file without one clear column for each required field is refused.
"""
from __future__ import annotations

import re
from typing import NamedTuple

from api.services.menu_ingest.canonical import CANONICAL_FIELDS, REQUIRED_FIELDS, Mapping


class _Wording(NamedTuple):
    word: str                      # The header must contain this word...
    extras: frozenset[str]         # ...and may also contain these.
    phrases: tuple[str, ...] = ()  # Looser names, used if no header has `word`.


def _words(text: str) -> frozenset[str]:
    return frozenset(text.split())


_WORDING: dict[str, _Wording] = {
    'name': _Wording('name', _words('product item'), ('product', 'title', 'product title')),
    'price': _Wording('price', _words('product item unit retail regular usd')),
    'category': _Wording('category', _words('product item'), ('product type', 'item type')),
    'brand': _Wording('brand', _words('product name'), ('manufacturer',)),
    'size': _Wording(
        'size', _words('product item unit package pack net'),
        ('weight', 'net weight', 'unit weight'),
    ),
    'strain': _Wording('strain', _words('name')),
    'thc': _Wording('thc', _words('total content percent percentage pct')),
    'cbd': _Wording('cbd', _words('total content percent percentage pct')),
    'description': _Wording('description', _words('product item')),
    'image_url': _Wording(
        'image', _words('product item url link'),
        ('photo', 'photo url', 'picture', 'picture url'),
    ),
}

_CAMEL_CASE_GAP = re.compile(r'(?<=[a-z0-9])(?=[A-Z])')
_NON_WORD = re.compile(r'[\W_]+')


def _header_words(header: str) -> frozenset[str]:
    return _words(_NON_WORD.sub(' ', _CAMEL_CASE_GAP.sub(' ', header)).lower())


def find_candidates(headers: list[str]) -> dict[str, list[str]]:
    """Return the best-fitting headers for each field. More than one is a tie."""
    split = [(header, _header_words(header)) for header in headers]
    found: dict[str, list[str]] = {}
    for field in CANONICAL_FIELDS:
        wording = _WORDING[field]
        allowed = wording.extras | {wording.word}
        phrases = [_words(p) for p in wording.phrases]
        direct = [h for h, words in split if wording.word in words and words <= allowed]
        found[field] = direct or [h for h, words in split if words in phrases]
    return found


def _mapping(field: str, header: str | None) -> Mapping:
    return Mapping(field, header, 100.0 if header is not None else 0.0)


def auto_detect(headers: list[str]) -> list[Mapping]:
    """Map each field to its only matching header, or to None."""
    return [
        _mapping(field, matches[0] if len(matches) == 1 else None)
        for field, matches in find_candidates(headers).items()
    ]


def required_fields_error(headers: list[str]) -> str | None:
    """Say which required fields have no single matching column, or return None."""
    candidates = find_candidates(headers)
    problems = [
        f'{field} (more than one column fits: {", ".join(candidates[field])})'
        if candidates[field] else f'{field} (no column fits)'
        for field in REQUIRED_FIELDS
        if len(candidates[field]) != 1
    ]
    if not problems:
        return None
    return (
        f'We could not match these required fields: {"; ".join(problems)}. '
        'Rename the columns in your file and try again.'
    )
