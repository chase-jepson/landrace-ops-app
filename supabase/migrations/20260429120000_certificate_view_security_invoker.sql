-- Run certificate_view with the caller's rights. A later migration replaces
-- this with a lookup function.

alter view public.certificate_view set (security_invoker = true);

grant select (id, user_id, course_id, completed_at)
  on public.user_path_completion to anon;

create policy user_path_completion_cert_lookup
  on public.user_path_completion
  for select
  to anon
  using (true);

grant select (user_id, display_name)
  on public.user_profiles to anon;

create policy user_profiles_cert_display_name
  on public.user_profiles
  for select
  to anon
  using (
    exists (
      select 1
      from public.user_path_completion upc
      where upc.user_id = user_profiles.user_id
    )
  );
