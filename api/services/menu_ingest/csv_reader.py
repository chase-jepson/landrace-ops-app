"""Read the text of a menu CSV into headers and rows."""
from __future__ import annotations

import codecs
import csv
import io

from api.services.menu_ingest.canonical import ParsedCsv

_UTF16_MARKS = (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)


def _decode(data: bytes) -> str:
    """Spreadsheet programs save CSV as UTF-8, UTF-16 with a mark, or Windows-1252."""
    if data.startswith(_UTF16_MARKS):
        return data.decode('utf-16', errors='replace')
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        return data.decode('cp1252', errors='replace')


def read_csv(data: bytes) -> ParsedCsv:
    """Skip blank lines. A short row gets empty values; extra cells are ignored."""
    lines = csv.reader(io.StringIO(_decode(data), newline=''))
    filled = [line for line in lines if any(cell.strip() for cell in line)]
    if not filled:
        return ParsedCsv(headers=(), rows=())
    headers = tuple(cell.strip() for cell in filled[0])
    rows = tuple(
        {header: line[i] if i < len(line) else '' for i, header in enumerate(headers)}
        for line in filled[1:]
    )
    return ParsedCsv(headers=headers, rows=rows)
