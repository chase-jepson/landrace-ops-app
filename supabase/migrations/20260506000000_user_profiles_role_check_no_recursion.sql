-- Check that a profile update keeps the role, through a helper function. The
-- helper returns only the caller's own role.

create or replace function public._user_profiles_current_role(p_user_id uuid)
returns text
language sql
security definer
set search_path = public
stable
as $$
  select role from public.user_profiles
   where user_id = p_user_id and user_id = auth.uid();
$$;

revoke all on function public._user_profiles_current_role(uuid) from public;
grant execute on function public._user_profiles_current_role(uuid) to authenticated;

drop policy if exists "users can update own profile" on public.user_profiles;

create policy "users can update own profile"
  on public.user_profiles
  for update
  using (
    (select auth.uid()) = user_id
  )
  with check (
    (select auth.uid()) = user_id
    and not (role is distinct from public._user_profiles_current_role(user_id))
  );
