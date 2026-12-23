-- Certificate view: only the columns that a certificate shows.
-- Later migrations change how it is read.

create or replace view public.certificate_view as
select
  upc.id,
  upc.completed_at,
  up.display_name,
  c.title as course_title,
  c.slug as course_slug
from public.user_path_completion upc
join public.user_profiles up on up.user_id = upc.user_id
join public.courses c on c.id = upc.course_id;

grant select on public.certificate_view to anon, authenticated;
