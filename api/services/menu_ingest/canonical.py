"""Menu CSV fields and the small types the CSV import shares."""
from __future__ import annotations

from dataclasses import dataclass
from typing import NamedTuple

# The menu fields a CSV can fill, in display order.
CANONICAL_FIELDS: tuple[str, ...] = (
    'name', 'price', 'category', 'brand', 'size',
    'strain', 'thc', 'cbd', 'description', 'image_url',
)

# A row without all three is left out of the menu.
REQUIRED_FIELDS: tuple[str, ...] = ('name', 'category', 'price')


class Mapping(NamedTuple):
    canonical: str
    source_header: str | None
    confidence: float


@dataclass(frozen=True)
class ParsedCsv:
    headers: tuple[str, ...]
    rows: tuple[dict[str, str], ...]
