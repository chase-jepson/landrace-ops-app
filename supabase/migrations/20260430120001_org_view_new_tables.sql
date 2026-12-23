-- Phase 30.2 Wave 0 - Four new tables for org-level view.
-- - organization_stores: per-org physical locations
-- - organization_member_stores: multi-store membership (join)
-- - organization_roles: per-org roles, seeded with 5 defaults on org creation
-- - organization_role_required_courses: matrix of role -> required courses

create table if not exists public.organization_stores (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

create index if not exists idx_organization_stores_org
  on public.organization_stores(org_id);

create table if not exists public.organization_member_stores (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id uuid not null references public.organization_stores(id) on delete cascade,
  primary key (org_id, user_id, store_id)
);

create index if not exists idx_organization_member_stores_user
  on public.organization_member_stores(user_id);

create table if not exists public.organization_roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  slug text not null,
  name text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, slug)
);

create index if not exists idx_organization_roles_org
  on public.organization_roles(org_id);

create table if not exists public.organization_role_required_courses (
  org_id uuid not null references public.organizations(id) on delete cascade,
  role_id uuid not null references public.organization_roles(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  primary key (role_id, course_id)
);

create index if not exists idx_organization_role_required_courses_org
  on public.organization_role_required_courses(org_id);
