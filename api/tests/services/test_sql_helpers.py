"""Unit tests for WhereBuilder."""
from __future__ import annotations

import pytest

from api.services.sql_helpers import WhereBuilder


def test_empty_builder_returns_empty_string():
    wb = WhereBuilder()
    where, args = wb.build()
    assert where == ''
    assert args == []


def test_single_clause():
    wb = WhereBuilder()
    wb.add('event_type = {}', 'login')
    where, args = wb.build()
    assert where == 'WHERE event_type = $1'
    assert args == ['login']


def test_multiple_clauses_increment_placeholders():
    wb = WhereBuilder()
    wb.add('event_type = {}', 'login')
    wb.add('surface = {}', 'web')
    wb.add('occurred_at >= {}', '2026-01-01')
    where, args = wb.build()
    assert where == 'WHERE event_type = $1 AND surface = $2 AND occurred_at >= $3'
    assert args == ['login', 'web', '2026-01-01']


def test_multi_arg_clause():
    wb = WhereBuilder()
    wb.add('event_type = {}', 'login')
    wb.add('(occurred_at, id) < ({}, {}::uuid)', '2026-01-01', 'abc')
    where, args = wb.build()
    assert where == 'WHERE event_type = $1 AND (occurred_at, id) < ($2, $3::uuid)'
    assert args == ['login', '2026-01-01', 'abc']


def test_clause_with_function_call():
    wb = WhereBuilder()
    wb.add("search_tsv @@ plainto_tsquery('english', {})", 'foo bar')
    where, args = wb.build()
    assert where == "WHERE search_tsv @@ plainto_tsquery('english', $1)"
    assert args == ['foo bar']


def test_placeholder_count_mismatch_raises():
    wb = WhereBuilder()
    with pytest.raises(ValueError, match='2 placeholders but got 1 values'):
        wb.add('a = {} AND b = {}', 'one')


def test_too_many_values_raises():
    wb = WhereBuilder()
    with pytest.raises(ValueError, match='1 placeholders but got 2 values'):
        wb.add('a = {}', 'one', 'two')
