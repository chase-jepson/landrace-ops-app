-- Let visitors count the quiz questions of the free core course.

grant select (id, lesson_id) on public.quiz_questions to anon;

create policy "quiz_questions_read_anon_free"
  on public.quiz_questions
  for select
  to anon
  using (
    exists (
      select 1
      from public.lessons l
      join public.courses c on c.id = l.course_id
      where l.id = quiz_questions.lesson_id
        and c.type = 'core'
    )
  );
