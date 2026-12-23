# ADR 0004: Option D — denormalized sort columns + cascade triggers for large-table default sorts

- Status: Accepted
- Date: 2026-05-02
- Deciders: Chase Jepson
- Context: Phase 29-14 catalog perf work; Phase 3.2 database review confirmation

## Context

The curated catalog default sort is `(brand_name, category_name, name)`
on the `products` table (hundreds of thousands of rows). The natural implementation joins
`products → brands → categories` and ORDERs by joined columns. Cold
load measured 6.7s with this approach because:

- The composite index on the joined columns can't exist (different
  tables).
- Postgres has to materialize the sort post-join.
- Adding LIMIT/OFFSET pagination doesn't help — the planner still has
  to scan the full join result.

Three alternatives were evaluated in Phase 29-14:

- **Option A** — materialized view refreshed nightly (rejected: stale
  on every catalog edit).
- **Option B** — generated columns + functional indexes (rejected:
  generated columns cannot reference other tables).
- **Option C** — write-time triggers maintaining a denormalized sort
  column (rejected initially as too much trigger surface).
- **Option D** — denormalized sort columns + composite btree + write
  triggers, with cascade triggers on parent tables for renames.

Option D shipped and dropped cold catalog load from 6.7s to 0.9s.

## Decision

For any large-table default sort that spans joins, denormalize the
sort keys onto the queried table and maintain them via triggers:

1. **Add `sort_*_lower text` columns** to the table being sorted, one
   per sort key derived from a foreign table. Use lowercase to make
   the sort case-insensitive.
2. **Backfill** with one-off `UPDATE` referencing the join.
3. **BEFORE-INSERT-OR-UPDATE trigger** on the queried table to
   maintain the sort cols when the source FK or local sort source
   changes.
4. **AFTER-UPDATE triggers on parent tables** (e.g. `categories.name`,
   `brands.name`) that cascade renames into the denormalized columns
   on the child table.
5. **`CREATE INDEX CONCURRENTLY`** on `(sort_a NULLS LAST,
   sort_b NULLS LAST, sort_c, id)` — the trailing `id` ensures stable
   pagination.
6. **Rewrite the ORDER BY** to reference the denormalized columns
   only. The join is still needed for projection but no longer
   required for the sort.

The reference implementation lives at
`supabase/migrations/20260422180000_*.sql` and
`supabase/migrations/20260422180001_*.sql`.

## Consequences

- Pattern is now reusable. The next candidate (likely the
  `dispensaries` directory default sort post-Phase 32) inherits the
  template.
- `CREATE INDEX CONCURRENTLY` cannot run inside `supabase db push`
  (transaction-wrapped) — apply via the Supabase dashboard SQL
  editor, or use a plain `CREATE INDEX` on a small table. See ADR 0007 for the migration discipline rule.
- Cascade triggers on parent tables add a small write-cost on rename.
  Acceptable because brand/category renames are rare (admin actions,
  not user actions).
- Reviewers must verify Option D for any future "default sort across
  joined columns on a >10k-row table" — this is now the canonical
  database-review HIGH trigger.
