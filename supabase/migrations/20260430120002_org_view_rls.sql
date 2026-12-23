-- Phase 30.2 Wave 0 - RLS for the 4 new tables.
-- Pattern matches existing 20260425100001_organizations_rls.sql:
--   - SELECT: any user who is a member or admin of the org.
--   - INSERT/UPDATE/DELETE: org admins only.
--   - public.is_admin() escalates super-admins everywhere.
--   - All auth.uid() wrapped as (select auth.uid()) per existing perf pattern.

-- =========================================================================
-- organization_stores
-- =========================================================================
alter table public.organization_stores enable row level security;

drop policy if exists "org_stores_member_select" on public.organization_stores;
create policy "org_stores_member_select"
  on public.organization_stores
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
    or org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists "org_stores_admin_write" on public.organization_stores;
create policy "org_stores_admin_write"
  on public.organization_stores
  for all to authenticated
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
-- organization_member_stores
-- =========================================================================
alter table public.organization_member_stores enable row level security;

drop policy if exists "org_member_stores_member_select" on public.organization_member_stores;
create policy "org_member_stores_member_select"
  on public.organization_member_stores
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
    or org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists "org_member_stores_admin_write" on public.organization_member_stores;
create policy "org_member_stores_admin_write"
  on public.organization_member_stores
  for all to authenticated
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
-- organization_roles
-- =========================================================================
alter table public.organization_roles enable row level security;

drop policy if exists "org_roles_member_select" on public.organization_roles;
create policy "org_roles_member_select"
  on public.organization_roles
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
    or org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists "org_roles_admin_write" on public.organization_roles;
create policy "org_roles_admin_write"
  on public.organization_roles
  for all to authenticated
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
-- organization_role_required_courses
-- =========================================================================
alter table public.organization_role_required_courses enable row level security;

drop policy if exists "org_role_required_courses_member_select"
  on public.organization_role_required_courses;
create policy "org_role_required_courses_member_select"
  on public.organization_role_required_courses
  for select to authenticated
  using (
    org_id in (
      select org_id from public.organization_members
      where user_id = (select auth.uid())
    )
    or org_id in (
      select org_id from public.organization_admins
      where user_id = (select auth.uid())
    )
    or public.is_admin()
  );

drop policy if exists "org_role_required_courses_admin_write"
  on public.organization_role_required_courses;
create policy "org_role_required_courses_admin_write"
  on public.organization_role_required_courses
  for all to authenticated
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
-- Grants
-- =========================================================================
grant select on public.organization_stores to authenticated;
grant select on public.organization_member_stores to authenticated;
grant select on public.organization_roles to authenticated;
grant select on public.organization_role_required_courses to authenticated;

grant select, insert, update, delete on public.organization_stores to service_role;
grant select, insert, update, delete on public.organization_member_stores to service_role;
grant select, insert, update, delete on public.organization_roles to service_role;
grant select, insert, update, delete on public.organization_role_required_courses to service_role;
