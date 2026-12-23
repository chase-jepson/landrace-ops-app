"""Tiny SQL builder helpers.

Replaces the hand-rolled `args.append(...); clauses.append(f'... ${len(args)}')`
pattern that several routers use (api/01 M-1). The hand-rolled pattern is
correct (it parameterizes properly, no SQL injection risk) but it's easy
to typo a `len(args) - 1` into the wrong clause when adding a multi-arg
filter, and reviewers have to re-derive the index math every time.

`WhereBuilder` does the bookkeeping:

    wb = WhereBuilder()
    if search:
        wb.add('search_tsv @@ plainto_tsquery(\\'english\\', {})', search)
    if event_type:
        wb.add('event_type = {}', event_type)

    where, args = wb.build()
    sql = f'SELECT ... FROM events {where} ORDER BY ...'
    rows = await conn.fetch(sql, *args)

`{}` is a placeholder that the builder replaces with `$N` at the right
position. Multi-arg clauses are supported by passing more values:

    wb.add('(occurred_at, id) < ({}, {}::uuid)', cursor_ts, cursor_id)

The `where` string already includes the `WHERE` keyword (or is empty when
no clauses were added), so callers don't need to handle that themselves.
"""
from __future__ import annotations

from typing import Any


class WhereBuilder:
    """Accumulate parameterized WHERE clauses without manual `$N` math."""

    def __init__(self) -> None:
        self._clauses: list[str] = []
        self._args: list[Any] = []

    def add(self, template: str, *values: Any) -> None:
        """Add a clause. `{}` placeholders consume one positional arg each.

        Raises ValueError if the placeholder count doesn't match the value
        count — that's almost always a typo and should fail loudly.
        """
        placeholder_count = template.count('{}')
        if placeholder_count != len(values):
            raise ValueError(
                f'WhereBuilder.add: template has {placeholder_count} '
                f'placeholders but got {len(values)} values: {template!r}'
            )
        rendered_parts: list[str] = []
        cursor = 0
        for value in values:
            self._args.append(value)
            idx = template.index('{}', cursor)
            rendered_parts.append(template[cursor:idx])
            rendered_parts.append(f'${len(self._args)}')
            cursor = idx + 2
        rendered_parts.append(template[cursor:])
        self._clauses.append(''.join(rendered_parts))

    def build(self) -> tuple[str, list[Any]]:
        """Return (where_clause_with_keyword, args_list).

        When no clauses were added, returns an empty string for the WHERE
        fragment so callers can drop it into f-strings without producing a
        bare `WHERE` keyword.
        """
        if not self._clauses:
            return '', self._args
        return 'WHERE ' + ' AND '.join(self._clauses), self._args

    def __len__(self) -> int:
        """Number of clauses added so far. Useful for callers that need to
        branch on whether any user-supplied filters were applied (e.g.
        choosing a parallel COUNT(*) vs pg_class.reltuples estimate)."""
        return len(self._clauses)
