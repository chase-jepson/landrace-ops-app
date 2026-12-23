-- Phase 30.1 - Wave 0 - service_role grants for the 6 new organization tables.
--
-- The Stripe webhook (FastAPI; api/routers/stripe_webhook.py extended in
-- Wave 1 plan 30.1-02) writes via SUPABASE_SERVICE_ROLE_KEY. service_role
-- bypasses RLS at the row level but still needs table-level verb grants.
--
-- user_course_access is granted in 20260425100003_user_course_access_rls.sql
-- alongside its policies (kept colocated for readability).

grant select, insert, update, delete on public.organizations to service_role;
grant select, insert, update, delete on public.organization_members to service_role;
grant select, insert, update, delete on public.organization_admins to service_role;
grant select, insert, update, delete on public.organization_domains to service_role;
grant select, insert, update, delete on public.organization_invites to service_role;
grant select, insert, update, delete on public.organization_purchases to service_role;
