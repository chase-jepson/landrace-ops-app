-- Phase 30.1 - Wave 0 - RLS policies for the 6 organization tables.
--
-- Policy shape per 30.1-PATTERNS.md (Wave 0 RLS template, lines 1208-1240):
--   - Members: SELECT rows for orgs they belong to (membership-scoped read).
--   - Admins (org-level): INSERT/UPDATE invites + domains.
--   - Super-admins (public.is_admin()): full SELECT escalation.
--   - service_role: bypasses RLS entirely (no policy needed); table-level
--     grants live in 20260425100006_service_role_grants_30_1.sql.
--
-- Notes:
--   - All `auth.uid()` calls wrapped as `(select auth.uid())` for 2x perf
--     (PATTERNS.md Pitfall 2).
--   - `public.is_admin()` reads the JWT user_role claim (helper at
--     20260424000500_is_admin_helper.sql).
--   - service_role writes via SUPABASE_DIRECT_URL (asyncpg superuser) so
--     RLS does not gate webhook writes (CONTEXT.md D-01).

-- =========================================================================
-- 1. organizations - members read their own; admins escalate
-- =========================================================================
alter table public.organizations enable row level security;

drop policy if exists "organizations_member_select" on public.organizations;
create policy "organizations_member_select"
  on public.organizations
  for select to authenticated
  using (
    id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
  );

drop policy if exists "organizations_admin_select" on public.organizations;
create policy "organizations_admin_select"
  on public.organizations
  for select to authenticated
  using (public.is_admin());

-- =========================================================================
-- 2. organization_members - members read their own org; admins escalate
-- =========================================================================
alter table public.organization_members enable row level security;

drop policy if exists "org_members_select" on public.organization_members;
create policy "org_members_select"
  on public.organization_members
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
  );

drop policy if exists "org_members_admin_select" on public.organization_members;
create policy "org_members_admin_select"
  on public.organization_members
  for select to authenticated
  using (public.is_admin());

-- =========================================================================
-- 3. organization_admins - members read their own org; super-admins escalate
-- =========================================================================
alter table public.organization_admins enable row level security;

drop policy if exists "org_admins_select" on public.organization_admins;
create policy "org_admins_select"
  on public.organization_admins
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
  );

drop policy if exists "org_admins_admin_select" on public.organization_admins;
create policy "org_admins_admin_select"
  on public.organization_admins
  for select to authenticated
  using (public.is_admin());

-- =========================================================================
-- 4. organization_domains - members read; org admins write; super-admins escalate
-- =========================================================================
alter table public.organization_domains enable row level security;

drop policy if exists "org_domains_select" on public.organization_domains;
create policy "org_domains_select"
  on public.organization_domains
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
  );

drop policy if exists "org_domains_admin_select" on public.organization_domains;
create policy "org_domains_admin_select"
  on public.organization_domains
  for select to authenticated
  using (public.is_admin());

drop policy if exists "org_domains_admin_insert" on public.organization_domains;
create policy "org_domains_admin_insert"
  on public.organization_domains
  for insert to authenticated
  with check (
    org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists "org_domains_admin_update" on public.organization_domains;
create policy "org_domains_admin_update"
  on public.organization_domains
  for update to authenticated
  using (
    org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  )
  with check (
    org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

-- =========================================================================
-- 5. organization_invites - members read; org admins write; super-admins escalate
-- =========================================================================
alter table public.organization_invites enable row level security;

drop policy if exists "org_invites_select" on public.organization_invites;
create policy "org_invites_select"
  on public.organization_invites
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
  );

drop policy if exists "org_invites_admin_select" on public.organization_invites;
create policy "org_invites_admin_select"
  on public.organization_invites
  for select to authenticated
  using (public.is_admin());

drop policy if exists "org_invites_admin_insert" on public.organization_invites;
create policy "org_invites_admin_insert"
  on public.organization_invites
  for insert to authenticated
  with check (
    org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists "org_invites_admin_update" on public.organization_invites;
create policy "org_invites_admin_update"
  on public.organization_invites
  for update to authenticated
  using (
    org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  )
  with check (
    org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

-- =========================================================================
-- 6. organization_purchases - members read; super-admins escalate.
--    Writes happen exclusively via service_role (Stripe webhook).
-- =========================================================================
alter table public.organization_purchases enable row level security;

drop policy if exists "org_purchases_select" on public.organization_purchases;
create policy "org_purchases_select"
  on public.organization_purchases
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
  );

drop policy if exists "org_purchases_admin_select" on public.organization_purchases;
create policy "org_purchases_admin_select"
  on public.organization_purchases
  for select to authenticated
  using (public.is_admin());

-- =========================================================================
-- Table grants: RLS gates row visibility, but the SQL verb itself needs
-- a grant. Authenticated needs SELECT for member-scoped reads; UPDATE on
-- domains + invites is required for org-admin writes.
-- =========================================================================

grant select on public.organizations to authenticated;
grant select on public.organization_members to authenticated;
grant select on public.organization_admins to authenticated;
grant select, insert, update on public.organization_domains to authenticated;
grant select, insert, update on public.organization_invites to authenticated;
grant select on public.organization_purchases to authenticated;
