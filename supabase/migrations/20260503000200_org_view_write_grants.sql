-- Write grants for the organization tables. Row level security limits writes
-- to organization admins.

GRANT INSERT, UPDATE, DELETE ON public.organization_stores TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.organization_member_stores TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.organization_roles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.organization_role_required_courses TO authenticated;
