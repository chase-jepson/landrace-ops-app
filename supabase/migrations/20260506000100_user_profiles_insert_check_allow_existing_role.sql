-- Let an existing profile be saved again with its current role.

drop policy if exists "users can insert own profile" on public.user_profiles;

create policy "users can insert own profile"
  on public.user_profiles
  for insert
  with check (
    (select auth.uid()) = user_id
    and (
      role is null
      or role = 'user'
      or role is not distinct from public._user_profiles_current_role(user_id)
    )
  );
