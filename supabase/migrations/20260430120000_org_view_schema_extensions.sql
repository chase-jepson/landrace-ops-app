-- Phase 30.2 Wave 0 - Schema extensions for org-level view (v1).
-- Design context lives in git history (deleted spec at
-- replaced by shipped code under web-next/app/operations-academy/manage/).
--
-- Adds columns to existing organization_* tables. New tables live in the
-- next migration. RLS adjustments live in the third migration.

-- =========================================================================
-- organizations: add seat_cap and overdue_days
-- =========================================================================
alter table public.organizations
  add column if not exists seat_cap integer not null default 0;

alter table public.organizations
  add column if not exists overdue_days integer not null default 30
  check (overdue_days >= 1 and overdue_days <= 365);

-- =========================================================================
-- organization_members: add role_slug, deactivated_at, accepted_invite_at
-- role_slug is a logical reference to organization_roles.slug within the
-- same org_id. Not a DB FK because role slugs are scoped per-org.
-- =========================================================================
alter table public.organization_members
  add column if not exists role_slug text;

alter table public.organization_members
  add column if not exists deactivated_at timestamptz;

alter table public.organization_members
  add column if not exists accepted_invite_at timestamptz;

-- =========================================================================
-- organization_invites: add role_slug + store_ids carried from invite UI
-- =========================================================================
alter table public.organization_invites
  add column if not exists role_slug text;

alter table public.organization_invites
  add column if not exists store_ids uuid[];

-- store_ids must be non-empty at insert time (per spec); enforced via CHECK.
-- Use IS NOT NULL because the column may be null on old rows.
alter table public.organization_invites
  drop constraint if exists organization_invites_store_ids_not_empty;
alter table public.organization_invites
  add constraint organization_invites_store_ids_not_empty
  check (store_ids is null or array_length(store_ids, 1) >= 1);
