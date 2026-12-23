# ADR 0007: Migration discipline — single tree, idempotent, transaction-safe

- Status: Accepted
- Date: 2026-05-02
- Deciders: Chase Jepson
- Context: Phase 1.4 supabase C-1; Phase 1.6 migration C-1; Phase 3.2 database review

## Context

Two migration-discipline failures landed during Phase 32 work and were
caught by the Phase 1 code review:

1. **`CREATE INDEX CONCURRENTLY` inside `supabase db push`** —
   `supabase db push` wraps every migration file in a transaction.
   `CONCURRENTLY` cannot run inside a transaction. The migration
   `20260422120000_products_filter_indexes.sql` errored on every
   fresh apply, blocking the pipeline. Prod survived only because
   someone pasted the indexes by hand via the dashboard.
2. **Phase 31/32 DDL outside `supabase/migrations/`** — six files
   under `migration/phase31_*.sql` and `migration/phase32_*.sql`
   defined tables that the live API queried. `supabase db push`
   never saw them. Fresh-clone bootstrap left the DB without the
   `comparison_runs` table family, and three later supabase
   migrations failed with `relation does not exist`. Phase 1.6
   backported all six into `supabase/migrations/` with
   timestamps that predate the dependent files.

Both failures shared a root cause: the migration tree was treated as
optional rather than canonical.

## Decision

All schema DDL MUST live under `supabase/migrations/` and follow these
rules:

1. **Single tree** — `supabase/migrations/` is the canonical, sole
   source of truth. No SQL files outside this directory may define
   tables, columns, indexes, policies, or grants that the live API
   reads or writes. Operator one-shots that touch data (not schema)
   may live elsewhere but must be marked `# COMPLETED` after their
   run.
2. **Idempotent** — every `CREATE TABLE`, `ADD COLUMN`,
   `CREATE INDEX`, `CREATE POLICY` uses `IF NOT EXISTS` (or the
   `DROP ... IF EXISTS` + `CREATE` pattern). Re-applying any
   migration must be a no-op on the already-applied state.
3. **Transaction-safe** — no `CREATE INDEX CONCURRENTLY` inside a
   migration applied by `supabase db push`. Use one of:
   - Plain `CREATE INDEX` for tables under ~100K rows where the
     `ACCESS EXCLUSIVE` lock is acceptable.
   - Move the migration to `.archive-already-applied/` and document
     in `supabase/migrations/README.md` that the index requires a
     manual dashboard SQL Editor paste.
4. **Pre-flight guards on destructive changes** — migrations that
   add CHECK constraints, NOT NULL constraints, or foreign keys
   against existing data MUST `DO $$ ... $$` block-check for
   violations and `RAISE EXCEPTION` with a clear remediation
   message. The fix-notes file from the originating phase
   documents the cleanup path.
5. **Apply order locked by timestamp** — the timestamp prefix is
   the apply order. Backports of older logical work get older
   timestamps (e.g. `20260423180000_phase31_comparison.sql`).
6. **No `CONCURRENTLY` outside `.archive-already-applied/`** — a
   pre-commit grep enforces this.

## Consequences

- Fresh clones can `npx supabase db push` against an empty Supabase
  project and produce a working DB.
- Disaster recovery from backup uses the migration tree as the
  authoritative reconstruction path.
- Operators who manually pasted indexes via the dashboard (the
  current Option D index situation) must explicitly archive the
  source migration with a README note so the next operator does not
  re-run a destructive variant.
- Any new migration that violates one of the rules above is a HIGH
  finding in Phase 1.4 / Phase 1.6 / Phase 3.2 reviews.
- The `migration/` directory at the repo root is for image rehost,
  schema-reconciliation one-shots, and operator scripts only — NOT
  for live schema DDL. The Phase 1.6 backports cleared the
  `phase31_*.sql` / `phase32_*.sql` orphans.
