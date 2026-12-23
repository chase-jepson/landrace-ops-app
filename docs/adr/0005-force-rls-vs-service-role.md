# ADR 0005: FORCE ROW LEVEL SECURITY vs service-role bypass — when to use which

- Status: Accepted
- Date: 2026-05-02
- Deciders: Chase Jepson

## Context

Supabase tables can have three RLS postures:

1. **No RLS** — every connection sees every row. Default for
   admin-only tables nobody else can reach.
2. **`ENABLE ROW LEVEL SECURITY`** — policies apply to non-owner
   roles. The schema-owner role (`postgres.<ref>`, used by FastAPI's
   asyncpg pool per `api/db.py`) bypasses policies entirely.
3. **`FORCE ROW LEVEL SECURITY`** — policies apply to ALL roles
   including the schema owner. The only escape is the `service_role`
   JWT context which Supabase docs designate as policy-bypassing.

## Decision

Use `FORCE ROW LEVEL SECURITY` when:

- The table contains PII / financial / entitlement data AND
- All write paths go through either (a) the supabase-js client with
  authenticated-user context, or (b) the supabase-js client with
  explicit service-role context, AND
- No FastAPI hot path reads or writes the table via the asyncpg pool
  as the schema owner.

Rely on the **schema-owner bypass** (RLS enabled but not forced) when:

- The FastAPI router needs unconstrained read/write access for
  legitimate cross-tenant aggregation (admin reports, revenue
  rollups, queue worker writes), AND
- The router itself enforces the access boundary (e.g.
  `require_admin()`, owner-only existence isolation per D-26).

The payment and access tables use an explicit owner policy together with FORCE. See [ADR 0008](0008-force-rls-implementation-path.md).

## Consequences

- A new table with payment or access data is checked against these rules before
  its first migration ships.
