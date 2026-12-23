-- Phase 30.1 - Wave 0 - RLS policies for user_course_access.
--
-- Policy model:
--   - Authenticated users SELECT only their own entitlement rows.
--   - public.is_admin() escalation gives super-admins read-all visibility.
--   - service_role bypasses RLS (writes happen via the Stripe webhook;
--     full DML grant lives in 20260425100006_service_role_grants_30_1.sql).
--   - No INSERT/UPDATE/DELETE policies for authenticated -- entitlement
--     mutations are server-only.

alter table public.user_course_access enable row level security;

drop policy if exists "user_course_access_own_select" on public.user_course_access;
create policy "user_course_access_own_select"
  on public.user_course_access
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_course_access_admin_select" on public.user_course_access;
create policy "user_course_access_admin_select"
  on public.user_course_access
  for select to authenticated
  using (public.is_admin());

grant select on public.user_course_access to authenticated;
grant select, insert, update, delete on public.user_course_access to service_role;
