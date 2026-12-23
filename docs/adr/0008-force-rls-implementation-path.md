# ADR 0008: How row level security is forced on sensitive tables

- Status: Accepted
- Date: 2026-05-03
- Deciders: Chase Jepson
- Context: follows [ADR 0005](0005-force-rls-vs-service-role.md)

## Context

The API connects to Postgres as the schema owner. In Postgres, the owner is not subject to row level security unless a table uses `FORCE ROW LEVEL SECURITY`. Forcing it with no other change would block the API itself.

## Options

- **A. Connect the API as a service role.** A cleaner model, but it changes the connection setup and every payment path at the same time.
- **B. Add a written policy for the owner role, then force row level security.** One migration, no API change, and the owner's access is visible in the policy list.
- **C. Change nothing.** Rejected.

## Decision

Option B. Each sensitive table that the API writes gets this block:

```sql
drop policy if exists <table>_owner_role_all on public.<table>;
create policy <table>_owner_role_all on public.<table>
  for all to postgres
  using (true) with check (true);
alter table public.<table> force row level security;
```

Copy it from `supabase/migrations/_TEMPLATE_force_rls.sql`.

## Consequences

- A new table with personal, payment, or access data ships with forced row level security from its first migration.
- The API still needs its own access checks. The owner policy does not limit it.
- Option A is still possible later.
