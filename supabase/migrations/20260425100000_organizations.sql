-- Phase 30.1 - Wave 0 - Organizations + members + admins + domains + invites + purchases.
--
-- Notes:
--   - No BEGIN/COMMIT: `supabase db push` wraps each file in a transaction.
--   - All indexes are plain CREATE INDEX (tables empty at apply time; db push
--     forbids CONCURRENTLY).
--   - plan_tier is bounded to ('none','single-store','multi-store','mso') for
--     organizations; organization_purchases excludes 'none' (a purchase always
--     resolves to a paid tier).

-- =========================================================================
-- 1. organizations
-- =========================================================================
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan_tier text not null default 'none'
    check (plan_tier in ('none','single-store','multi-store','mso')),
  stripe_customer_id text,
  created_at timestamptz not null default now()
);

-- =========================================================================
-- 2. organization_members
-- =========================================================================
create table if not exists public.organization_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- =========================================================================
-- 3. organization_admins
-- =========================================================================
create table if not exists public.organization_admins (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- =========================================================================
-- 4. organization_domains
-- =========================================================================
create table if not exists public.organization_domains (
  org_id uuid not null references public.organizations(id) on delete cascade,
  domain text not null,
  verified_at timestamptz,
  primary key (org_id, domain)
);

-- =========================================================================
-- 5. organization_invites
-- =========================================================================
create table if not exists public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  invited_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_organization_invites_email
  on public.organization_invites(email);
create index if not exists idx_organization_invites_org
  on public.organization_invites(org_id);

-- =========================================================================
-- 6. organization_purchases
-- =========================================================================
create table if not exists public.organization_purchases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  stripe_session_id text not null unique,
  plan_tier text not null check (plan_tier in ('single-store','multi-store','mso')),
  amount_cents integer not null,
  purchased_at timestamptz not null default now()
);

-- =========================================================================
-- Lookup index for the auth-callback domain-gate auto-join (Wave 2 plan 30.1-04).
-- Only verified domains participate; partial index is small + fast.
-- =========================================================================
create index if not exists idx_organization_domains_lookup
  on public.organization_domains(domain) where verified_at is not null;
