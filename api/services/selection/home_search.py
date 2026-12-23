"""Home-store type-ahead search (COMP-01) for /compare step 1.

Operator types their dispensary name (e.g. 'Example') and gets up to 10 matches
ordered by prefix-first then alpha. Strictly parameterized SQL (T-31-02).
"""
from __future__ import annotations

from dataclasses import dataclass

from asyncpg import Pool


@dataclass(frozen=True)
class HomeResult:
    id: str
    name: str
    city: str | None
    state: str | None
    latitude: float | None
    longitude: float | None


# $1 = query string, $2 = limit.
# Prefix matches sort ahead of substring matches; within each bucket sort by name.
# Hard-filter to dispensaries with a menu URL on file — without
# one, /api/compare/ingest/dispensary will 422, so showing these rows in the
# typeahead produces a dead-end pick.
_SQL = '''
    SELECT id, name, city, state, latitude, longitude
    FROM dispensaries
    WHERE (name ILIKE $1 || '%'
           OR name ILIKE '%' || $1 || '%')
      AND menu_url IS NOT NULL
    ORDER BY
      CASE WHEN name ILIKE $1 || '%' THEN 0 ELSE 1 END,
      name
    LIMIT $2
'''


async def search_home_dispensaries(
    pool: Pool,
    query: str,
    *,
    limit: int = 10,
) -> list[HomeResult]:
    """Return up to `limit` dispensaries matching `query` by prefix/substring.

    Empty/whitespace-only and short queries (< 3 chars) short-circuit to [].

    The 3-char minimum exists because the SQL fallback to a leading-wildcard
    substring match (`%X%`) defeats every btree index on `name` and forces a
    sequential scan. On a large table that is slow — fine
    once but trivial to weaponize via type-ahead spam. Capping at 3 chars
    means the prefix-anchored ILIKE narrows enough that the substring
    fallback only scans a handful of rows. (api/01 M-4)
    """
    q = (query or '').strip()
    if len(q) < 3:
        return []
    async with pool.acquire() as conn:
        rows = await conn.fetch(_SQL, q, limit)
    return [
        HomeResult(
            id=row['id'],
            name=row['name'],
            city=row.get('city') if hasattr(row, 'get') else row['city'],
            state=row.get('state') if hasattr(row, 'get') else row['state'],
            latitude=row.get('latitude') if hasattr(row, 'get') else row['latitude'],
            longitude=row.get('longitude') if hasattr(row, 'get') else row['longitude'],
        )
        for row in rows
    ]
