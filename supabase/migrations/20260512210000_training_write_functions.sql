-- Lessons and quizzes are recorded through two functions,
-- mark_lesson_complete() and record_quiz_attempt(). The server grades the
-- answers. Users can still read their own progress.

set local search_path = public, pg_catalog;

create or replace function public.mark_lesson_complete(p_lesson_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_user_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  -- Reject completion calls for lessons that do not exist - prevents
  -- spurious user_progress rows for deleted lessons.
  if not exists (select 1 from public.lessons where id = p_lesson_id) then
    raise exception 'lesson_not_found';
  end if;

  insert into public.user_progress (user_id, lesson_id, completed_at, updated_at)
  values (v_user_id, p_lesson_id, now(), now())
  on conflict (user_id, lesson_id) do update
    set completed_at = coalesce(public.user_progress.completed_at, excluded.completed_at),
        updated_at = now();
end;
$$;

comment on function public.mark_lesson_complete(uuid) is
  'Issue #6: SECURITY DEFINER write-side RPC. The only legitimate way for an '
  'authenticated user to mark a lesson complete. Idempotent - re-calls do not '
  'overwrite the first completed_at stamp.';

revoke all on function public.mark_lesson_complete(uuid) from public;
grant execute on function public.mark_lesson_complete(uuid) to authenticated;

create or replace function public.record_quiz_attempt(
  p_lesson_id uuid,
  p_answers jsonb
)
returns table (
  attempt_number int,
  score int,
  total int,
  passed boolean,
  results jsonb
)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
#variable_conflict use_column
declare
  c_questions_per_quiz constant int := 5;
  c_pass_ratio constant numeric := 0.8;
  v_user_id uuid := auth.uid();
  v_attempt_number int;
  v_required int;
  v_valid int;
  v_correct int;
  v_passed boolean;
  v_results jsonb;
  v_now timestamptz := now();
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  if jsonb_typeof(p_answers) <> 'array' then
    raise exception 'answers_must_be_array';
  end if;

  select least(c_questions_per_quiz, count(*)) into v_required
    from public.quiz_questions q
    where q.lesson_id = p_lesson_id and q.retired_at is null;
  if v_required = 0 then
    raise exception 'lesson_has_no_quiz';
  end if;

  -- The answers must be for exactly that many different questions of this
  -- lesson. Otherwise one right answer could pass the quiz.
  select count(distinct q.id) into v_valid
    from jsonb_array_elements(p_answers) as a(value)
    join public.quiz_questions q
      on q.id = (a.value->>'question_id')::uuid
      and q.lesson_id = p_lesson_id
      and q.retired_at is null;
  if v_valid <> v_required or jsonb_array_length(p_answers) <> v_required then
    raise exception 'wrong_questions';
  end if;

  select coalesce(max(uqa.attempt_number), 0) + 1 into v_attempt_number
    from public.user_quiz_attempts uqa
    where uqa.user_id = v_user_id and uqa.lesson_id = p_lesson_id;

  with graded as (
    insert into public.user_quiz_attempts as uqa (
      user_id, lesson_id, question_id, chosen_index, is_correct,
      attempt_number, attempted_at
    )
    select
      v_user_id, p_lesson_id, q.id, (a.value->>'chosen_index')::int,
      (a.value->>'chosen_index')::int = q.correct_index,
      v_attempt_number, v_now
    from jsonb_array_elements(p_answers) as a(value)
    join public.quiz_questions q on q.id = (a.value->>'question_id')::uuid
    returning uqa.question_id, uqa.is_correct
  )
  select
    count(*) filter (where g.is_correct),
    jsonb_agg(jsonb_build_object(
      'question_id', q.id,
      'is_correct', g.is_correct,
      'correct_index', q.correct_index,
      'explanation', q.explanation
    ))
    into v_correct, v_results
    from graded g
    join public.quiz_questions q on q.id = g.question_id;

  v_passed := v_correct::numeric / v_required >= c_pass_ratio;
  -- A failed attempt shows which questions were wrong, but not the answers.
  if not v_passed then
    select jsonb_agg(r.value - 'correct_index' - 'explanation') into v_results
      from jsonb_array_elements(v_results) as r(value);
  end if;

  insert into public.user_progress as up (
    user_id, lesson_id, attempt_count, best_score, passed,
    completed_at, updated_at
  )
  values (
    v_user_id, p_lesson_id, 1, v_correct::numeric / v_required,
    v_passed, v_now, v_now
  )
  on conflict (user_id, lesson_id) do update
    set attempt_count = up.attempt_count + 1,
        best_score = greatest(up.best_score, excluded.best_score),
        passed = greatest(up.best_score, excluded.best_score) >= c_pass_ratio,
        completed_at = coalesce(up.completed_at, v_now),
        updated_at = v_now;

  return query select
    v_attempt_number, v_correct, v_required, v_passed, v_results;
end;
$$;

comment on function public.record_quiz_attempt(uuid, jsonb) is
  'Grades one complete quiz attempt, saves it, and returns the result. Only a '
  'passed attempt returns the correct answers. Browser roles cannot read them '
  'in any other way.';

revoke all on function public.record_quiz_attempt(uuid, jsonb) from public;
grant execute on function public.record_quiz_attempt(uuid, jsonb) to authenticated;

revoke insert, update, delete on public.user_progress from authenticated;
revoke insert, update, delete on public.user_quiz_attempts from authenticated;
revoke insert, update, delete on public.user_path_completion from authenticated;

revoke insert, update, delete on public.user_progress from anon;
revoke insert, update, delete on public.user_quiz_attempts from anon;
revoke insert, update, delete on public.user_path_completion from anon;
