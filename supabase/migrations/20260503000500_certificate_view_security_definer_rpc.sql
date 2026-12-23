-- Read one certificate by its ID through get_certificate_by_id().

create or replace function public.get_certificate_by_id(p_id uuid)
returns table (
  id uuid,
  completed_at timestamptz,
  display_name text,
  course_title text,
  course_slug text
)
language sql
security definer
set search_path = public, pg_catalog
as $$
  select
    cv.id,
    cv.completed_at,
    cv.display_name,
    cv.course_title,
    cv.course_slug
  from public.certificate_view cv
  where cv.id = p_id
$$;

comment on function public.get_certificate_by_id(uuid) is
  'Returns one certificate by its ID. The ID is random, so only someone who '
  'has the link can open it.';

grant execute on function public.get_certificate_by_id(uuid) to anon, authenticated;

revoke select on public.certificate_view from anon, authenticated;

drop policy if exists user_path_completion_cert_lookup
  on public.user_path_completion;

revoke select (id, user_id, course_id, completed_at)
  on public.user_path_completion from anon;

drop policy if exists user_profiles_cert_display_name
  on public.user_profiles;

revoke select (user_id, display_name)
  on public.user_profiles from anon;
