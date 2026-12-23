-- Force row level security on the organization and training tables, with an
-- explicit policy for the server role. See ADR 0008.

drop policy if exists user_profiles_owner_role_all on public.user_profiles;
create policy user_profiles_owner_role_all on public.user_profiles
  for all to postgres
  using (true) with check (true);
alter table public.user_profiles force row level security;

drop policy if exists organizations_owner_role_all on public.organizations;
create policy organizations_owner_role_all on public.organizations
  for all to postgres
  using (true) with check (true);
alter table public.organizations force row level security;

drop policy if exists organization_members_owner_role_all on public.organization_members;
create policy organization_members_owner_role_all on public.organization_members
  for all to postgres
  using (true) with check (true);
alter table public.organization_members force row level security;

drop policy if exists organization_invites_owner_role_all on public.organization_invites;
create policy organization_invites_owner_role_all on public.organization_invites
  for all to postgres
  using (true) with check (true);
alter table public.organization_invites force row level security;

drop policy if exists organization_roles_owner_role_all on public.organization_roles;
create policy organization_roles_owner_role_all on public.organization_roles
  for all to postgres
  using (true) with check (true);
alter table public.organization_roles force row level security;

drop policy if exists organization_domains_owner_role_all on public.organization_domains;
create policy organization_domains_owner_role_all on public.organization_domains
  for all to postgres
  using (true) with check (true);
alter table public.organization_domains force row level security;

drop policy if exists lessons_owner_role_all on public.lessons;
create policy lessons_owner_role_all on public.lessons
  for all to postgres
  using (true) with check (true);
alter table public.lessons force row level security;

drop policy if exists lesson_section_videos_owner_role_all on public.lesson_section_videos;
create policy lesson_section_videos_owner_role_all on public.lesson_section_videos
  for all to postgres
  using (true) with check (true);
alter table public.lesson_section_videos force row level security;

drop policy if exists quiz_questions_owner_role_all on public.quiz_questions;
create policy quiz_questions_owner_role_all on public.quiz_questions
  for all to postgres
  using (true) with check (true);
alter table public.quiz_questions force row level security;

drop policy if exists courses_owner_role_all on public.courses;
create policy courses_owner_role_all on public.courses
  for all to postgres
  using (true) with check (true);
alter table public.courses force row level security;

drop policy if exists user_path_completion_owner_role_all on public.user_path_completion;
create policy user_path_completion_owner_role_all on public.user_path_completion
  for all to postgres
  using (true) with check (true);
alter table public.user_path_completion force row level security;
