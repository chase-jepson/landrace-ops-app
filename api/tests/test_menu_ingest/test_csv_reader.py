"""Menu CSV text to headers and rows."""
from __future__ import annotations

import pytest

from api.services.menu_ingest.csv_reader import read_csv

TEXT = 'Name,Price\nCrème Brûlée,12\n'


@pytest.mark.parametrize('encoding', ['utf-8', 'utf-8-sig', 'utf-16', 'cp1252'])
def test_reads_the_encodings_that_spreadsheets_save(encoding):
    parsed = read_csv(TEXT.encode(encoding))
    assert parsed.headers == ('Name', 'Price')
    assert parsed.rows == ({'Name': 'Crème Brûlée', 'Price': '12'},)


def test_skips_blank_lines_and_trims_headers():
    parsed = read_csv(b'\n Name , Price\n\nA,1\n,\nB,2\n')
    assert parsed.headers == ('Name', 'Price')
    assert [row['Name'] for row in parsed.rows] == ['A', 'B']


def test_short_and_long_rows_fit_the_headers():
    parsed = read_csv(b'Name,Price\nA\nB,2,extra\n')
    assert parsed.rows == ({'Name': 'A', 'Price': ''}, {'Name': 'B', 'Price': '2'})


def test_quoted_values_can_hold_commas_and_line_breaks():
    parsed = read_csv(b'Name,Price\r\n"Big, bright\nbud","1,250.00"\r\n')
    assert parsed.rows == ({'Name': 'Big, bright\nbud', 'Price': '1,250.00'},)


def test_empty_file_has_no_headers_or_rows():
    parsed = read_csv(b'')
    assert (parsed.headers, parsed.rows) == ((), ())
