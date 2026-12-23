-- Row level security for the training tables. Content is read-only for
-- signed-in users. Progress and quiz attempts are visible to their owner only.
-- Later migrations replace some of these policies.

alter table public.courses enable row level security;
drop policy if exists "courses_read_auth" on public.courses;
create policy "courses_read_auth"
  on public.courses
  for select to authenticated
  using (auth.uid() is not null);

alter table public.lessons enable row level security;
drop policy if exists "lessons_read_auth" on public.lessons;
create policy "lessons_read_auth"
  on public.lessons
  for select to authenticated
  using (auth.uid() is not null);

alter table public.quiz_questions enable row level security;
drop policy if exists "quiz_questions_read_auth" on public.quiz_questions;
create policy "quiz_questions_read_auth"
  on public.quiz_questions
  for select to authenticated
  using (auth.uid() is not null);

alter table public.user_progress enable row level security;

drop policy if exists "user_progress_own_select" on public.user_progress;
create policy "user_progress_own_select"
  on public.user_progress
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_progress_own_insert" on public.user_progress;
create policy "user_progress_own_insert"
  on public.user_progress
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_progress_own_update" on public.user_progress;
create policy "user_progress_own_update"
  on public.user_progress
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.user_quiz_attempts enable row level security;

drop policy if exists "attempts_own_select" on public.user_quiz_attempts;
create policy "attempts_own_select"
  on public.user_quiz_attempts
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "attempts_own_insert" on public.user_quiz_attempts;
create policy "attempts_own_insert"
  on public.user_quiz_attempts
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

alter table public.user_path_completion enable row level security;

drop policy if exists "completion_own_select" on public.user_path_completion;
create policy "completion_own_select"
  on public.user_path_completion
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "completion_own_insert" on public.user_path_completion;
create policy "completion_own_insert"
  on public.user_path_completion
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "completion_public_read_by_id" on public.user_path_completion;
create policy "completion_public_read_by_id"
  on public.user_path_completion
  for select to anon, authenticated
  using (true);

grant select on public.courses to authenticated;
grant select on public.lessons to authenticated;
grant select on public.quiz_questions to authenticated;
grant select, insert, update on public.user_progress to authenticated;
grant select, insert on public.user_quiz_attempts to authenticated;
grant select, insert on public.user_path_completion to authenticated;

grant select on public.user_path_completion to anon;
