"""Homepage hero stats.

Single endpoint that returns live-but-cached counts for the landing page.
One SQL round-trip, four counts. Cached on the web side via Next.js
`revalidate` so the DB sees this endpoint at most a few times per hour.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends

from api.db import get_pool
from api.schemas import HomepageStats

router = APIRouter()


_STATS_SQL = """
select
  (select count(*) from products) as products,
  (select count(*) from brands) as brands,
  (select count(*) from dispensaries) as dispensaries,
  (select count(distinct state) from dispensaries
    where state is not null and state <> '') as dispensary_states
"""


@router.get('/api/stats/homepage', response_model=HomepageStats)
async def homepage_stats(pool=Depends(get_pool)) -> HomepageStats:
    async with pool.acquire() as conn:
        rows = await conn.fetch(_STATS_SQL)
    row = rows[0] if rows else {}
    return HomepageStats(
        products=int(row.get('products') or 0),
        brands=int(row.get('brands') or 0),
        dispensaries=int(row.get('dispensaries') or 0),
        dispensary_states=int(row.get('dispensary_states') or 0),
    )
