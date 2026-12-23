-- Phase 30.2 Wave 0 - seed_org_default_roles(p_org_id uuid)
--
-- Inserts the 5 default roles + their default required-course matrix
-- for a freshly created org. Idempotent: uses ON CONFLICT DO NOTHING so
-- a second call is a safe no-op.
--
-- Required-course matrix matches the spec exactly. Course slugs reference
-- public.courses.slug which are stable post-Phase-30.

create or replace function public.seed_org_default_roles(p_org_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r_foh uuid;
  r_boh uuid;
  r_mgr uuid;
  r_buy uuid;
  r_ops uuid;
begin
  insert into public.organization_roles (org_id, slug, name, is_default)
  values
    (p_org_id, 'front-of-house', 'Front of House', true),
    (p_org_id, 'back-of-house', 'Back of House', true),
    (p_org_id, 'manager', 'Manager', true),
    (p_org_id, 'buyer', 'Buyer', true),
    (p_org_id, 'operations-leader', 'Operations Leader', true)
  on conflict (org_id, slug) do nothing;

  select id into r_foh from public.organization_roles
    where org_id = p_org_id and slug = 'front-of-house';
  select id into r_boh from public.organization_roles
    where org_id = p_org_id and slug = 'back-of-house';
  select id into r_mgr from public.organization_roles
    where org_id = p_org_id and slug = 'manager';
  select id into r_buy from public.organization_roles
    where org_id = p_org_id and slug = 'buyer';
  select id into r_ops from public.organization_roles
    where org_id = p_org_id and slug = 'operations-leader';

  insert into public.organization_role_required_courses (org_id, role_id, course_id)
  select p_org_id, r_foh, c.id from public.courses c
  where c.slug in ('core-cannabis','role-front-of-house','elective-product-expertise')
  on conflict do nothing;

  insert into public.organization_role_required_courses (org_id, role_id, course_id)
  select p_org_id, r_boh, c.id from public.courses c
  where c.slug in ('core-cannabis','role-back-of-house','elective-compliance-mastery','elective-product-expertise')
  on conflict do nothing;

  insert into public.organization_role_required_courses (org_id, role_id, course_id)
  select p_org_id, r_mgr, c.id from public.courses c
  where c.slug in (
    'core-cannabis','role-manager','elective-advanced-retail',
    'elective-compliance-mastery','elective-product-expertise','elective-financial-acumen'
  )
  on conflict do nothing;

  insert into public.organization_role_required_courses (org_id, role_id, course_id)
  select p_org_id, r_buy, c.id from public.courses c
  where c.slug in (
    'core-cannabis','role-buyer','elective-advanced-retail',
    'elective-product-expertise','elective-financial-acumen'
  )
  on conflict do nothing;

  insert into public.organization_role_required_courses (org_id, role_id, course_id)
  select p_org_id, r_ops, c.id from public.courses c
  where c.slug in (
    'core-cannabis','role-operations-leader','elective-advanced-retail',
    'elective-compliance-mastery','elective-product-expertise','elective-financial-acumen'
  )
  on conflict do nothing;
end;
$$;

revoke all on function public.seed_org_default_roles(uuid) from public;
grant execute on function public.seed_org_default_roles(uuid) to service_role;
