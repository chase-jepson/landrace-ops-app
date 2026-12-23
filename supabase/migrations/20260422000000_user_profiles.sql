-- Phase 29 Plan 29-07: user_profiles table + RLS + triggers
-- References: 29-RESEARCH.md §6 lines 493-548; 29-CONTEXT.md D-11

-- 1. Table
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  theme text not null default 'mint-dark'
    check (theme in ('mint-dark','orange-dark','forest-light','navy-light')),
  home_dispensary_id text references public.dispensaries(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Index for auth.uid() lookup (RLS performance)
create index if not exists user_profiles_user_id_idx
  on public.user_profiles (user_id);

-- 3. Row Level Security
alter table public.user_profiles enable row level security;

-- 4. Policies — row-owner pattern (D-11 alignment)
-- Using (select auth.uid()) wrapping for performance: evaluated once per query,
-- not once per row (Supabase performance best practice).
drop policy if exists "users can read own profile" on public.user_profiles;
create policy "users can read own profile"
  on public.user_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "users can insert own profile" on public.user_profiles;
create policy "users can insert own profile"
  on public.user_profiles for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "users can update own profile" on public.user_profiles;
create policy "users can update own profile"
  on public.user_profiles for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 5. Auto-create profile on signup via trigger
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_profiles (user_id, theme)
  values (new.id, 'mint-dark');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 6. updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists user_profiles_set_updated_at on public.user_profiles;
create trigger user_profiles_set_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

-- 7. Grants (authenticated role needs table-level grants in addition to RLS)
grant select, insert, update on public.user_profiles to authenticated;
