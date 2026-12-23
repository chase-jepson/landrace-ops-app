"""10-nearest competitor selection (COMP-03, RESEARCH Pattern 4).

SQL uses earthdistance (cube + earthdistance extensions, GiST index from
Plan 32-01 `idx_dispensaries_earth`) to:

  1. Compute exact great-circle distance via `earth_distance`
  2. Collapse MSO chains — one dispensary per parent brand — via
     ROW_NUMBER OVER PARTITION BY COALESCE(parent_brand_id, id)

Result: the 10 nearest distinct-parent-brand dispensaries to the home store.

Updated 2026-04-24 (32-uat product tweak):
  - Default limit dropped from 20 → 10 (fewer, faster, more focused cohort)
  - 20-mile distance cap removed — we always return the 10 closest, even if
    they're in the next metro. Avoids auto-refunds in sparse rural markets.
  - `earth_box` pre-filter dropped along with the cap — without a radius
    there's no bounding box to apply. The GiST index still accelerates the
    distance ORDER BY on populated dispensary tables.
"""
from __future__ import annotations

from dataclasses import dataclass

from asyncpg import Pool


@dataclass(frozen=True)
class CompetitorRow:
    id: str
    name: str
    menu_url: str | None
    latitude: float
    longitude: float
    miles: float
    parent_brand_id: str | None
    # Issue #315: number of dispensaries under the same parent brand,
    # used by the leaderboard to classify chain_affiliation (independent
    # / small-chain / regional-MSO / national-MSO). Falls back to 1 when
    # parent_brand_id is NULL (independent operator). Derived per-query
    # so we don't carry stale chain-size counts on the brand row itself.
    chain_size: int = 1
    # Issue #327: editorial classification of the store's neighborhood
    # shape ('urban' / 'suburban_arterial' / 'corridor' / 'tourism').
    # NULL on rows that haven't been classified yet - the leaderboard
    # hides the badge in that case so we don't surface stale defaults.
    trade_area_type: str | None = None


# SQL: 10 nearest distinct-parent dispensaries, no distance cap.
# $1 = home dispensary id (text), $2 = limit (int).
# 1609.344 = meters per mile — converts earth_distance result to miles.
_SQL = '''
WITH home AS (
  SELECT latitude, longitude FROM dispensaries WHERE id = $1
),
candidates AS (
  SELECT
    d.id,
    d.name,
    d.menu_url,
    d.latitude,
    d.longitude,
    d.owner_brand_id,
    d.trade_area_type,
    b.parent_brand_id,
    earth_distance(
      ll_to_earth(h.latitude, h.longitude),
      ll_to_earth(d.latitude, d.longitude)
    ) / 1609.344 AS miles
  FROM dispensaries d
  CROSS JOIN home h
  LEFT JOIN brands b ON b.id = d.owner_brand_id
  WHERE d.id != $1
    AND d.latitude IS NOT NULL
    AND d.longitude IS NOT NULL
),
-- Issue #315 + #330: count dispensaries per parent brand so the FE can
-- render 'small-chain / regional-MSO / national-MSO' badges without a
-- second query. Independents (owner_brand_id IS NULL) collapse to size 1.
--
-- #330: the original CTE filtered on b2.parent_brand_id IS NOT NULL,
-- which excluded MSO parent rows that have parent_brand_id=NULL (they
-- ARE the parent). Now we group by COALESCE(parent_brand_id, id) so
-- top-level MSO brands count their own dispensaries.
chain_size AS (
  SELECT
    COALESCE(b2.parent_brand_id, b2.id) AS chain_brand_id,
    count(*) AS dispensary_count
  FROM dispensaries d2
  LEFT JOIN brands b2 ON b2.id = d2.owner_brand_id
  WHERE d2.owner_brand_id IS NOT NULL
  GROUP BY COALESCE(b2.parent_brand_id, b2.id)
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (
      PARTITION BY COALESCE(parent_brand_id, id)
      ORDER BY miles
    ) AS rn_per_mso
  FROM candidates
)
SELECT
  r.id, r.name,
  r.menu_url,
  r.latitude, r.longitude, r.miles, r.parent_brand_id,
  r.trade_area_type,
  COALESCE(cs.dispensary_count, 1) AS chain_size
FROM ranked r
LEFT JOIN chain_size cs
  ON cs.chain_brand_id = COALESCE(r.parent_brand_id, r.owner_brand_id)
WHERE r.rn_per_mso = 1
ORDER BY r.miles
LIMIT $2
'''


async def select_nearest(
    pool: Pool,
    home_dispensary_id: str,
    *,
    limit: int = 10,
) -> list[CompetitorRow]:
    """Return up to `limit` distinct-parent-brand competitors, nearest-first.

    No distance cap — always returns `limit` rows (or fewer only if the
    dispensaries table has fewer distinct parents available). The quality
    gate for auto-refund has been dropped (32-uat) so every paid run
    produces a report.
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(_SQL, home_dispensary_id, limit)
    def _opt(row, key: str):
        return row.get(key) if hasattr(row, 'get') else row[key]

    return [
        CompetitorRow(
            id=row['id'],
            name=row['name'],
            menu_url=_opt(row, 'menu_url'),
            latitude=float(row['latitude']),
            longitude=float(row['longitude']),
            miles=float(row['miles']),
            parent_brand_id=_opt(row, 'parent_brand_id'),
            chain_size=int(_opt(row, 'chain_size') or 1),
            trade_area_type=_opt(row, 'trade_area_type'),
        )
        for row in rows
    ]
