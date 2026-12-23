-- Let visitors read the public training catalog. Later migrations narrow this.

grant select on public.courses to anon;
grant select on public.lessons to anon;
grant select on public.quiz_questions to anon;

drop policy if exists "courses_read_auth" on public.courses;
create policy "courses_read_public"
  on public.courses
  for select to anon, authenticated
  using (true);

drop policy if exists "lessons_read_auth" on public.lessons;
create policy "lessons_read_public"
  on public.lessons
  for select to anon, authenticated
  using (true);

drop policy if exists "quiz_questions_read_auth" on public.quiz_questions;
create policy "quiz_questions_read_public"
  on public.quiz_questions
  for select to anon, authenticated
  using (true);
