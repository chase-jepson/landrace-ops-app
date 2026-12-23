"""Parse the size and price text of a menu row."""
from __future__ import annotations

import re

_PRICE_RE = re.compile(r'([\$]?\s*)(\d+(?:[.,]\d{1,2})?)')


def canonicalize_size(raw: str | None, category: str) -> str | None:
    if not raw:
        return None
    s = raw.strip().lower().replace(' ', '')
    # Normalize "3.5g", "3.5grams" -> "3.5g"; "500mg", "500milligrams" -> "500mg"
    s = re.sub(r'grams?$', 'g', s)
    s = re.sub(r'milligrams?$', 'mg', s)
    m = re.match(r'^(\d+(?:\.\d+)?)(mg|g|oz|pk|pack)$', s)
    if not m:
        m2 = re.match(r'^(\d+)pack$', s)
        if m2:
            return f'{m2.group(1)}pk'
        return None
    value, unit = float(m.group(1)), m.group(2)
    if unit == 'pack':
        unit = 'pk'
    # Flower context: "500mg" -> "0.5g", "3500mg" -> "3.5g". Edibles/tinctures keep mg.
    if unit == 'mg' and category == 'flower':
        value = value / 1000.0
        unit = 'g'
    value_str = str(int(value)) if value.is_integer() else str(value)
    return f'{value_str}{unit}'


def parse_price_cents(raw) -> int | None:
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        return int(round(float(raw) * 100))
    s = str(raw).strip()
    if not s or s in ('—', '-', 'N/A', 'n/a'):
        return None
    # Remove commas used as thousand separators ($1,234.56)
    normalized = s.replace(',', '')
    m = _PRICE_RE.search(normalized)
    if not m:
        return None
    try:
        v = float(m.group(2))
    except ValueError:
        return None
    return int(round(v * 100))
