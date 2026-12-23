-- Performance hardening 2026-04-29: consolidate admin + owner policies
-- into single OR'd policies on every table the linter flagged.
--
-- Pattern: when a table has two permissive SELECT (or INSERT) policies
-- for the same role - one for "admin can see everything" and one for
-- "owner can see their own" - Postgres has to evaluate both for every
-- row. Folding into a single policy with `is_admin() OR <owner check>`
-- is functionally identical and runs once per row.
--
-- All consolidated SELECT policies use is_admin() (which itself reads
-- (select auth.uid()) under the hood, so it's already initplan-safe).
-- Owner clauses keep `(select auth.uid()) = user_id` form.
--
-- For tables where the admin policy is FOR ALL (errors, events,
-- page_views, identity_stitches, feature_flags), the admin's INSERT
-- side is the linter-flagged overlap with the authed insert policy.
-- We drop the FOR ALL and re-add the admin's read/update/delete
-- privileges as separate policies, then fold admin INSERT into the
-- authed insert via OR.

-- ============================================================
-- comparison_run_competitors (SELECT)
-- ============================================================
drop policy if exists comp_run_competitors_admin_select on public.comparison_run_competitors;
drop policy if exists comp_run_competitors_parent_select on public.comparison_run_competitors;

create policy comp_run_competitors_select
  on public.comparison_run_competitors
  for select
  to authenticated
  using (
    is_admin()
    or exists (
      select 1
      from comparison_runs r
      where r.id = comparison_run_competitors.run_id
        and r.user_id = (select auth.uid())
    )
  );

-- ============================================================
-- comparison_run_scores (SELECT)
-- ============================================================
drop policy if exists comp_run_scores_admin_select on public.comparison_run_scores;
drop policy if exists comp_run_scores_parent_select on public.comparison_run_scores;

create policy comp_run_scores_select
  on public.comparison_run_scores
  for select
  to authenticated
  using (
    is_admin()
    or exists (
      select 1
      from comparison_runs r
      where r.id = comparison_run_scores.run_id
        and r.user_id = (select auth.uid())
    )
  );

-- ============================================================
-- comparison_runs (SELECT)
-- ============================================================
drop policy if exists comparison_runs_admin_select on public.comparison_runs;
drop policy if exists comparison_runs_own_select on public.comparison_runs;

create policy comparison_runs_select
  on public.comparison_runs
  for select
  to authenticated
  using (is_admin() or (select auth.uid()) = user_id);

-- ============================================================
-- errors (INSERT) - admin_all is FOR ALL; split it
-- ============================================================
drop policy if exists errors_admin_all on public.errors;
drop policy if exists errors_authed_insert on public.errors;

-- Keep admin's read/update/delete via three small policies; INSERT
-- becomes part of the authed insert below.
create policy errors_admin_select
  on public.errors for select to authenticated using (is_admin());
create policy errors_admin_update
  on public.errors for update to authenticated
  using (is_admin()) with check (is_admin());
create policy errors_admin_delete
  on public.errors for delete to authenticated using (is_admin());

create policy errors_authed_insert
  on public.errors
  for insert
  to authenticated
  with check (
    is_admin()
    or user_id is null
    or user_id = (select auth.uid())
  );

-- ============================================================
-- events (INSERT) - same pattern as errors
-- ============================================================
drop policy if exists events_admin_all on public.events;
drop policy if exists events_authed_insert on public.events;

create policy events_admin_select
  on public.events for select to authenticated using (is_admin());
create policy events_admin_update
  on public.events for update to authenticated
  using (is_admin()) with check (is_admin());
create policy events_admin_delete
  on public.events for delete to authenticated using (is_admin());

create policy events_authed_insert
  on public.events
  for insert
  to authenticated
  with check (
    is_admin()
    or user_id is null
    or user_id = (select auth.uid())
  );

-- ============================================================
-- feature_flags (SELECT) - admin is FOR ALL; read_all is anon+authed
-- ============================================================
drop policy if exists feature_flags_admin on public.feature_flags;
-- Keep feature_flags_read_all (anon+authenticated SELECT true) as is
-- so authenticated still reads. Admin gets write privileges via three
-- targeted policies.
create policy feature_flags_admin_insert
  on public.feature_flags for insert to authenticated with check (is_admin());
create policy feature_flags_admin_update
  on public.feature_flags for update to authenticated
  using (is_admin()) with check (is_admin());
create policy feature_flags_admin_delete
  on public.feature_flags for delete to authenticated using (is_admin());

-- ============================================================
-- identity_stitches (INSERT) - admin is FOR ALL; own_insert is INSERT
-- ============================================================
drop policy if exists identity_stitches_admin on public.identity_stitches;
drop policy if exists identity_stitches_own_insert on public.identity_stitches;

create policy identity_stitches_admin_select
  on public.identity_stitches for select to authenticated using (is_admin());
create policy identity_stitches_admin_update
  on public.identity_stitches for update to authenticated
  using (is_admin()) with check (is_admin());
create policy identity_stitches_admin_delete
  on public.identity_stitches for delete to authenticated using (is_admin());

create policy identity_stitches_insert
  on public.identity_stitches
  for insert
  to authenticated
  with check (is_admin() or user_id = (select auth.uid()));

-- ============================================================
-- organization_admins (SELECT)
-- ============================================================
drop policy if exists org_admins_admin_select on public.organization_admins;
drop policy if exists org_admins_select on public.organization_admins;

create policy org_admins_select
  on public.organization_admins
  for select
  to authenticated
  using (
    is_admin()
    or org_id in (
      select org_id from organization_members
      where user_id = (select auth.uid())
    )
  );

-- ============================================================
-- organization_domains (SELECT)
-- ============================================================
drop policy if exists org_domains_admin_select on public.organization_domains;
drop policy if exists org_domains_select on public.organization_domains;

create policy org_domains_select
  on public.organization_domains
  for select
  to authenticated
  using (
    is_admin()
    or org_id in (
      select org_id from organization_members
      where user_id = (select auth.uid())
    )
  );

-- ============================================================
-- organization_invites (SELECT)
-- ============================================================
drop policy if exists org_invites_admin_select on public.organization_invites;
drop policy if exists org_invites_select on public.organization_invites;

create policy org_invites_select
  on public.organization_invites
  for select
  to authenticated
  using (
    is_admin()
    or org_id in (
      select org_id from organization_members
      where user_id = (select auth.uid())
    )
  );

-- ============================================================
-- organization_members (SELECT)
-- ============================================================
-- A policy on organization_members cannot read that table itself, so this
-- function does.
create or replace function public.current_user_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select org_id from public.organization_members where user_id = auth.uid();
$$;
revoke all on function public.current_user_org_ids() from public;
grant execute on function public.current_user_org_ids() to authenticated;

drop policy if exists org_members_admin_select on public.organization_members;
drop policy if exists org_members_select on public.organization_members;

create policy org_members_select
  on public.organization_members
  for select
  to authenticated
  using (
    is_admin()
    or org_id in (select public.current_user_org_ids())
  );

-- ============================================================
-- organization_purchases (SELECT)
-- ============================================================
drop policy if exists org_purchases_admin_select on public.organization_purchases;
drop policy if exists org_purchases_select on public.organization_purchases;

create policy org_purchases_select
  on public.organization_purchases
  for select
  to authenticated
  using (
    is_admin()
    or org_id in (
      select org_id from organization_members
      where user_id = (select auth.uid())
    )
  );

-- ============================================================
-- organizations (SELECT)
-- ============================================================
drop policy if exists organizations_admin_select on public.organizations;
drop policy if exists organizations_member_select on public.organizations;

create policy organizations_select
  on public.organizations
  for select
  to authenticated
  using (
    is_admin()
    or id in (
      select org_id from organization_members
      where user_id = (select auth.uid())
    )
  );

-- ============================================================
-- page_views (INSERT) - same pattern as errors / events
-- ============================================================
drop policy if exists page_views_admin_all on public.page_views;
drop policy if exists page_views_authed_insert on public.page_views;

create policy page_views_admin_select
  on public.page_views for select to authenticated using (is_admin());
create policy page_views_admin_update
  on public.page_views for update to authenticated
  using (is_admin()) with check (is_admin());
create policy page_views_admin_delete
  on public.page_views for delete to authenticated using (is_admin());

create policy page_views_authed_insert
  on public.page_views
  for insert
  to authenticated
  with check (
    is_admin()
    or user_id is null
    or user_id = (select auth.uid())
  );

-- ============================================================
-- payments (SELECT) - flagged for multiple roles incl anon
-- ============================================================
drop policy if exists payments_admin_select on public.payments;
drop policy if exists payments_owner_select on public.payments;

create policy payments_select
  on public.payments
  for select
  using (is_admin() or (select auth.uid()) = user_id);

-- ============================================================
-- user_course_access (SELECT)
-- ============================================================
drop policy if exists user_course_access_admin_select on public.user_course_access;
drop policy if exists user_course_access_own_select on public.user_course_access;

create policy user_course_access_select
  on public.user_course_access
  for select
  to authenticated
  using (is_admin() or (select auth.uid()) = user_id);
