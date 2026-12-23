-- Allow 'authorize_net' as a source of course access.

begin;

alter table public.user_course_access
  drop constraint if exists user_course_access_granted_via_check;

alter table public.user_course_access
  add constraint user_course_access_granted_via_check
  check (granted_via in ('stripe', 'authorize_net', 'admin', 'migration', 'org_grant'));

commit;
