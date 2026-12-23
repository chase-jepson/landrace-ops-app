"""Create the job queue tables, once per database, and close them to browsers.

    .venv/bin/python scripts/create_queue_tables.py

Uses SUPABASE_DIRECT_URL. The queue library makes its tables in the public
schema, which Supabase opens to browser roles. Row level security without a
policy closes them; the API reads them as the table owner.
"""
from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

LOCK_TABLES = '''
do $$
declare
  t regclass;
begin
  for t in
    select oid::regclass from pg_class
     where relnamespace = 'public'::regnamespace
       and relkind in ('r', 'p') and relname like 'procrastinate%'
  loop
    execute format('alter table %s enable row level security', t);
  end loop;
end $$
'''


async def main() -> None:
    dsn = os.environ.get('SUPABASE_DIRECT_URL')
    if not dsn:
        raise SystemExit('Set SUPABASE_DIRECT_URL first.')
    import asyncpg

    from api.services.queue.worker import apply_schema

    conn = await asyncpg.connect(dsn, statement_cache_size=0)
    try:
        if not await conn.fetchval("select to_regclass('public.procrastinate_jobs')"):
            await apply_schema()
        await conn.execute(LOCK_TABLES)
    finally:
        await conn.close()
    print('The job queue tables are ready.')


if __name__ == '__main__':
    asyncio.run(main())
