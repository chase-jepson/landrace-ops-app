"""Phase 32 schema introspection test. Runs against live Supabase (requires SUPABASE_DIRECT_URL)."""
from __future__ import annotations

import os

import pytest
import pytest_asyncio

_DIRECT_URL = os.environ.get('SUPABASE_DIRECT_URL')
# Fall back to the pooler URL when direct DNS isn't reachable (local dev often runs
# via the pooler because db.<ref>.supabase.co requires IPv6). The skip gate below
# still requires SUPABASE_DIRECT_URL explicitly so CI without DB creds skips cleanly.
DIRECT_URL = _DIRECT_URL or os.environ.get('SUPABASE_POOLER_URL_FOR_SCHEMA_TESTS')

pytestmark = pytest.mark.skipif(
    not _DIRECT_URL,
    reason='SUPABASE_DIRECT_URL not set — skip live-DB schema checks',
)


@pytest_asyncio.fixture
async def conn():
    # Function-scoped (not module-scoped per plan spec) because pytest-asyncio 1.x
    # binds the event loop per-function by default; a module-scoped async fixture
    # attaches its connection to a loop that no longer exists when later tests run,
    # causing "attached to a different loop" errors. Function scope recreates the
    # connection per test — ~14 quick connects, negligible overhead for introspection.
    #
    # statement_cache_size=0 is required when DIRECT_URL points at a pgbouncer
    # (transaction-mode) pooler — which is how this repo's SUPABASE_POOLER_URL is
    # configured. With prepared-statement caching enabled, asyncpg raises
    # DuplicatePreparedStatementError after the first fetch. Setting the cache to 0
    # makes every query re-prepare, which is safe for introspection queries.
    # On a direct connection (port 5432) this setting is harmless.
    import asyncpg
    c = await asyncpg.connect(DIRECT_URL, statement_cache_size=0)
    try:
        yield c
    finally:
        await c.close()


PHASE31_TABLES = {
    'comparison_runs',
    'comparison_run_competitors',
    'comparison_run_scores',
    # Phase 36: stripe_payments replaced by payments + payment_webhook_events
    'payments',
    'payment_webhook_events',
    'csv_parses',
}

PROTECTED_TABLES = {
    'comparison_runs',
    'comparison_run_competitors',
    'comparison_run_scores',
    # Phase 36: stripe_payments replaced by payments
    'payments',
}


@pytest.mark.asyncio
async def test_extensions_installed(conn):
    rows = await conn.fetch(
        "select extname from pg_extension where extname in ('cube','earthdistance')"
    )
    names = {r['extname'] for r in rows}
    assert names == {'cube', 'earthdistance'}


@pytest.mark.asyncio
async def test_dispensaries_owner_brand_id_exists(conn):
    row = await conn.fetchrow(
        """
        select column_name, data_type, is_nullable
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'dispensaries'
          and column_name = 'owner_brand_id'
        """
    )
    assert row is not None, 'dispensaries.owner_brand_id missing'
    assert row['is_nullable'] == 'YES'


@pytest.mark.asyncio
async def test_user_profiles_extended_columns(conn):
    rows = await conn.fetch(
        """
        select column_name from information_schema.columns
        where table_schema = 'public'
          and table_name = 'user_profiles'
          and column_name in ('home_dispensary_id','role')
        """
    )
    assert {r['column_name'] for r in rows} == {'home_dispensary_id', 'role'}


@pytest.mark.asyncio
async def test_all_phase31_tables_exist(conn):
    rows = await conn.fetch(
        """
        select table_name from information_schema.tables
        where table_schema = 'public'
          and table_name = any($1::text[])
        """,
        list(PHASE31_TABLES),
    )
    found = {r['table_name'] for r in rows}
    assert found == PHASE31_TABLES, f'missing: {PHASE31_TABLES - found}'


@pytest.mark.asyncio
async def test_comparison_runs_status_check(conn):
    row = await conn.fetchrow(
        """
        select pg_get_constraintdef(c.oid) as def
        from pg_constraint c
        join pg_class t on t.oid = c.conrelid
        where t.relname = 'comparison_runs'
          and c.contype = 'c'
          and pg_get_constraintdef(c.oid) like '%status%'
        """
    )
    assert row is not None
    definition = row['def']
    for state in ('pending', 'paid', 'reading', 'scoring', 'completed', 'failed', 'refunded'):
        assert state in definition, f"status CHECK missing '{state}'"


@pytest.mark.asyncio
async def test_unique_constraints(conn):
    # (table, columns) pairs we expect as unique.
    expected = [
        ('comparison_run_competitors', {'run_id', 'dispensary_id'}),
        ('comparison_run_scores', {'run_id', 'dispensary_id', 'dimension'}),
    ]
    for table, cols in expected:
        rows = await conn.fetch(
            """
            select a.attname
            from pg_index i
            join pg_class t on t.oid = i.indrelid
            join pg_attribute a on a.attrelid = t.oid and a.attnum = any(i.indkey)
            where t.relname = $1 and i.indisunique = true
            """,
            table,
        )
        found = {r['attname'] for r in rows}
        assert cols.issubset(found), f'{table} missing unique cols; got {found}'


@pytest.mark.asyncio
async def test_external_session_id_is_unique(conn):
    """Webhooks look a payment up by (processor, external_session_id)."""
    row = await conn.fetchrow(
        "select indexdef from pg_indexes where indexname = 'idx_payments_external_session'"
    )
    assert row is not None, 'payments has no index for the webhook lookup'
    assert 'UNIQUE' in row['indexdef']
    assert '(processor, external_session_id)' in row['indexdef']


@pytest.mark.asyncio
async def test_earthdistance_gist_index(conn):
    row = await conn.fetchrow(
        "select indexdef from pg_indexes where indexname = 'idx_dispensaries_earth'"
    )
    assert row is not None, 'idx_dispensaries_earth missing'
    definition = row['indexdef']
    assert 'gist' in definition.lower()
    assert 'll_to_earth' in definition


@pytest.mark.asyncio
async def test_rls_enabled_on_protected_tables(conn):
    rows = await conn.fetch(
        """
        select relname, relrowsecurity
        from pg_class
        where relname = any($1::text[])
        """,
        list(PROTECTED_TABLES),
    )
    enabled = {r['relname'] for r in rows if r['relrowsecurity']}
    assert enabled == PROTECTED_TABLES, f'RLS not enabled on: {PROTECTED_TABLES - enabled}'


@pytest.mark.asyncio
async def test_owner_and_admin_policies_exist(conn):
    # One policy can cover both cases, so check what the read rules say, not
    # what the policies are called.
    rows = await conn.fetch(
        """
        select tablename, qual
        from pg_policies
        where schemaname = 'public'
          and cmd = 'SELECT'
          and tablename = any($1::text[])
        """,
        list(PROTECTED_TABLES),
    )
    for table in PROTECTED_TABLES:
        rules = ' '.join(r['qual'] or '' for r in rows if r['tablename'] == table)
        assert 'is_admin()' in rules, f'{table}: admins cannot read'
        assert 'auth.uid()' in rules, f'{table}: owners cannot read'
        assert 'user_id' in rules, f'{table}: no owner check'


@pytest.mark.asyncio
async def test_csv_parses_table_exists(conn):
    row = await conn.fetchrow(
        """
        select column_name
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'csv_parses'
          and column_name = 'user_id'
        """
    )
    assert row is not None, 'csv_parses.user_id missing'


@pytest.mark.asyncio
async def test_csv_parses_rls_and_owner_policy(conn):
    enabled = await conn.fetchval(
        "select relrowsecurity from pg_class where relname = 'csv_parses'"
    )
    assert enabled is True, 'csv_parses RLS not enabled'
    rows = await conn.fetch(
        """
        select policyname from pg_policies
        where schemaname = 'public' and tablename = 'csv_parses'
        """
    )
    names = [r['policyname'] for r in rows]
    assert len(names) >= 1, 'csv_parses missing owner policy'


@pytest.mark.asyncio
async def test_comparison_runs_emails_sent_column(conn):
    row = await conn.fetchrow(
        """
        select column_name, data_type, is_nullable, column_default
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'comparison_runs'
          and column_name = 'emails_sent'
        """
    )
    assert row is not None, 'comparison_runs.emails_sent missing'
    assert row['data_type'] == 'jsonb'
    assert row['is_nullable'] == 'NO'
