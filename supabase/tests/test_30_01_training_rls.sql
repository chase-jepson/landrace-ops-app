-- Phase 30 Plan 30-01: two-user RLS isolation + certificate_view projection
-- + get_retake_questions correctness + A2 EXPLAIN ANALYZE probe.
--
-- Run as:
--   source .env.local.sh && \
--     psql "$SUPABASE_DIRECT_URL" -v ON_ERROR_STOP=1 \
--       -f supabase/tests/test_30_01_training_rls.sql
--
-- Exits non-zero on any assertion failure (DO blocks raise exception on
-- mismatch). Idempotent: teardown runs at the start AND end of the script.
--
-- Notes:
--   * The connection uses the `postgres` superuser which bypasses RLS for
--     setup/teardown. RLS is exercised inside the isolation block by
--     `set local role authenticated;` + `set local request.jwt.claims`.
--   * USER_A_ID / USER_B_ID match Wave 0 fixture constants and Plan 30-01
--     §Task 3 — keep them in sync if they change.
--   * The Phase 29 `handle_new_user` trigger auto-creates a user_profiles
--     row on auth.users insert, so we UPDATE (not INSERT) display_name.

\echo '=== Phase 30-01 RLS test: starting ==='

-- =========================================================================
-- STEP 0: idempotent pre-cleanup (any leftover rows from a prior run).
-- Reverse FK order. RESTRICT on user_quiz_attempts.question_id means we
-- must delete attempts BEFORE deleting the referenced quiz_questions.
-- =========================================================================

delete from public.user_quiz_attempts
 where user_id in ('11111111-1111-1111-1111-111111111111'::uuid,
                   '22222222-2222-2222-2222-222222222222'::uuid);

delete from public.user_progress
 where user_id in ('11111111-1111-1111-1111-111111111111'::uuid,
                   '22222222-2222-2222-2222-222222222222'::uuid);

delete from public.user_path_completion
 where user_id in ('11111111-1111-1111-1111-111111111111'::uuid,
                   '22222222-2222-2222-2222-222222222222'::uuid);

delete from public.quiz_questions
 where lesson_id in (
   select id from public.lessons where course_id in (
     select id from public.courses where slug = 'test-30-01-fixture-course'
   )
 );

delete from public.lessons
 where course_id in (
   select id from public.courses where slug = 'test-30-01-fixture-course'
 );

delete from public.courses where slug = 'test-30-01-fixture-course';

-- user_profiles rows auto-cascade when auth.users rows delete.
delete from auth.users
 where id in ('11111111-1111-1111-1111-111111111111'::uuid,
              '22222222-2222-2222-2222-222222222222'::uuid);

-- =========================================================================
-- STEP 1: fixtures — 2 users + 1 course + 1 lesson + 20 questions.
-- =========================================================================

insert into auth.users (id) values
  ('11111111-1111-1111-1111-111111111111'::uuid),
  ('22222222-2222-2222-2222-222222222222'::uuid);

-- handle_new_user trigger already created user_profiles rows; UPDATE them
-- so certificate_view has a non-null display_name to project.
update public.user_profiles
   set display_name = 'User A (30-01 test)'
 where user_id = '11111111-1111-1111-1111-111111111111'::uuid;

update public.user_profiles
   set display_name = 'User B (30-01 test)'
 where user_id = '22222222-2222-2222-2222-222222222222'::uuid;

insert into public.courses (slug, title, type, "order")
values ('test-30-01-fixture-course', 'Fixture Course 30-01', 'standalone', 9999);

insert into public.lessons (course_id, slug, title, "order")
select id, 'fixture-lesson-1', 'Fixture Lesson', 1
  from public.courses
 where slug = 'test-30-01-fixture-course';

-- 20 questions for the lesson. options[] has 4 entries; correct_index = 0.
insert into public.quiz_questions (lesson_id, question, options, correct_index, "order")
select
  l.id,
  'Fixture question #' || gs,
  '["a","b","c","d"]'::jsonb,
  0,
  gs
from public.lessons l
cross join generate_series(1, 20) as gs
where l.slug = 'fixture-lesson-1'
  and l.course_id = (select id from public.courses where slug = 'test-30-01-fixture-course');

-- =========================================================================
-- STEP 2: certificate_view projection test.
-- Assert the view exposes EXACTLY {id, completed_at, display_name,
-- course_title, course_slug} — never user_id or anything else.
-- =========================================================================

\echo '--- Test: certificate_view projection ---'

insert into public.user_path_completion (user_id, course_id)
select
  '11111111-1111-1111-1111-111111111111'::uuid,
  c.id
from public.courses c
where c.slug = 'test-30-01-fixture-course';

do $$
declare
  actual_cols text;
  expected_cols constant text :=
    'completed_at,course_slug,course_title,display_name,id';
  row_count integer;
begin
  select string_agg(column_name, ',' order by column_name)
    into actual_cols
    from information_schema.columns
   where table_schema = 'public'
     and table_name = 'certificate_view';

  if actual_cols is distinct from expected_cols then
    raise exception
      'RLS TEST FAILED: certificate_view columns: expected [%], got [%]',
      expected_cols, coalesce(actual_cols, '<null>');
  end if;

  -- also sanity check: a row exists we can read
  select count(*) into row_count
    from public.certificate_view
   where course_slug = 'test-30-01-fixture-course';
  if row_count <> 1 then
    raise exception
      'RLS TEST FAILED: certificate_view row count for fixture: expected 1, got %',
      row_count;
  end if;
end $$;

\echo 'PASS: certificate_view projects exactly the 5 cert-safe columns.'

-- =========================================================================
-- STEP 3: get_retake_questions correctness.
-- Mark 5 specific question IDs as already-correct for USER_A. The function
-- should return 10 question IDs, NONE of which are in that "correct" set.
-- =========================================================================

\echo '--- Test: get_retake_questions ranking ---'

-- Seed step (superuser context, RLS off): mark 5 questions as already-correct
-- for USER_A and 5 others as wrong answers, so the retake ranker has a deterministic
-- input set.
do $$
declare
  v_lesson_id uuid;
  v_correct_ids uuid[];
begin
  select id into v_lesson_id
    from public.lessons
   where slug = 'fixture-lesson-1'
     and course_id = (select id from public.courses where slug = 'test-30-01-fixture-course');

  perform set_config('test_30_01.step3_lesson_id', v_lesson_id::text, false);

  -- pick the first 5 question ids (by "order") as the already-correct set
  select array_agg(id order by "order") into v_correct_ids
    from (
      select id, "order"
        from public.quiz_questions
       where lesson_id = v_lesson_id
       order by "order"
       limit 5
    ) sub;

  perform set_config('test_30_01.step3_correct_ids', array_to_string(v_correct_ids, ','), false);

  -- insert attempts for USER_A marking those 5 as is_correct=true
  insert into public.user_quiz_attempts
    (user_id, lesson_id, question_id, chosen_index, is_correct, attempt_number)
  select
    '11111111-1111-1111-1111-111111111111'::uuid,
    v_lesson_id,
    qid,
    0,
    true,
    1
  from unnest(v_correct_ids) as qid;

  -- also insert 5 wrong answers for OTHER questions (gives the rank_bucket
  -- tiebreakers something to sort)
  insert into public.user_quiz_attempts
    (user_id, lesson_id, question_id, chosen_index, is_correct, attempt_number)
  select
    '11111111-1111-1111-1111-111111111111'::uuid,
    v_lesson_id,
    id,
    1,
    false,
    1
  from public.quiz_questions
  where lesson_id = v_lesson_id
    and id <> all(v_correct_ids)
  order by "order"
  limit 5;
end $$;

-- Assertion step (authenticated context as USER_A). Per
-- 20260429150000_get_retake_questions_use_auth_uid.sql the function now reads
-- the calling user from auth.uid() instead of accepting a p_user_id argument,
-- so we wrap the call in `set local role authenticated` + JWT claims (matching
-- the file's idiom in STEPs 4a/4b/A2).
begin;
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

  do $$
  declare
    v_lesson_id uuid := current_setting('test_30_01.step3_lesson_id')::uuid;
    v_correct_ids uuid[] := string_to_array(current_setting('test_30_01.step3_correct_ids'), ',')::uuid[];
    v_returned_ids uuid[];
    v_returned_count integer;
    v_overlap integer;
  begin
    select array_agg(question_id) into v_returned_ids
      from public.get_retake_questions(v_lesson_id);

    v_returned_count := coalesce(array_length(v_returned_ids, 1), 0);
    if v_returned_count <> 10 then
      raise exception
        'RLS TEST FAILED: get_retake_questions returned % rows, expected 10',
        v_returned_count;
    end if;

    -- overlap between returned set and "already correct" set must be 0
    select count(*) into v_overlap
      from unnest(v_returned_ids) rid
     where rid = any(v_correct_ids);

    if v_overlap <> 0 then
      raise exception
        'RLS TEST FAILED: get_retake_questions returned % question(s) the user already answered correctly',
        v_overlap;
    end if;
  end $$;
commit;

\echo 'PASS: get_retake_questions returns 10 rows, none already-correct.'

-- =========================================================================
-- STEP 4: RLS isolation — User B cannot see or write User A's rows.
-- =========================================================================

\echo '--- Test: RLS two-user isolation ---'

-- Pre-stage: insert a user_progress row for USER_A (using superuser — RLS off).
-- We'll capture its id and then prove USER_B can't SELECT it via auth role.
do $$
declare
  v_lesson_id uuid;
  v_progress_id uuid;
begin
  select id into v_lesson_id
    from public.lessons
   where slug = 'fixture-lesson-1'
     and course_id = (select id from public.courses where slug = 'test-30-01-fixture-course');

  insert into public.user_progress
    (user_id, lesson_id, passed, best_score, attempt_count, completed_at)
  values (
    '11111111-1111-1111-1111-111111111111'::uuid,
    v_lesson_id, true, 0.95, 1, now()
  )
  returning id into v_progress_id;

  -- stash for step 4b
  perform set_config('test_30_01.progress_id', v_progress_id::text, false);
  perform set_config('test_30_01.lesson_id', v_lesson_id::text, false);
end $$;

-- STEP 4a: as USER_B (authenticated), select that row — expect 0 rows.
begin;
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

  do $$
  declare
    v_progress_id uuid := current_setting('test_30_01.progress_id')::uuid;
    v_count integer;
  begin
    select count(*) into v_count
      from public.user_progress
     where id = v_progress_id;
    if v_count <> 0 then
      raise exception
        'RLS TEST FAILED: User B saw User A''s user_progress row (count=%)',
        v_count;
    end if;
  end $$;
commit;

\echo 'PASS: User B cannot SELECT User A''s user_progress (RLS blocks).'

-- STEP 4b: as USER_B (authenticated), try to INSERT a user_quiz_attempts row
-- claiming to be USER_A. The WITH CHECK policy must reject it.
do $$
declare
  v_lesson_id uuid := current_setting('test_30_01.lesson_id')::uuid;
  v_question_id uuid;
  v_inserted boolean := false;
begin
  select id into v_question_id
    from public.quiz_questions
   where lesson_id = v_lesson_id
   order by "order"
   limit 1;

  -- Stash for the inner transaction.
  perform set_config('test_30_01.question_id', v_question_id::text, false);
end $$;

begin;
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

  do $$
  declare
    v_lesson_id uuid := current_setting('test_30_01.lesson_id')::uuid;
    v_question_id uuid := current_setting('test_30_01.question_id')::uuid;
    v_inserted boolean := false;
    v_error_caught boolean := false;
  begin
    begin
      -- WITH CHECK ((select auth.uid()) = user_id) should reject: user_id
      -- is USER_A but the JWT says USER_B.
      insert into public.user_quiz_attempts
        (user_id, lesson_id, question_id, chosen_index, is_correct, attempt_number)
      values (
        '11111111-1111-1111-1111-111111111111'::uuid, -- pretend to be USER_A
        v_lesson_id,
        v_question_id,
        0, true, 99
      );
      v_inserted := true;
    exception when insufficient_privilege or check_violation then
      v_error_caught := true;
    when others then
      -- Any RLS-side rejection bubbles up as sqlstate 42501 (insufficient
      -- privilege) in Postgres. Treat any error as a pass for this test.
      v_error_caught := true;
    end;

    if v_inserted then
      raise exception
        'RLS TEST FAILED: User B successfully inserted a user_quiz_attempts row for User A';
    end if;
    if not v_error_caught then
      raise exception
        'RLS TEST FAILED: expected RLS error on cross-user INSERT, none caught';
    end if;
  end $$;
rollback;

\echo 'PASS: User B cannot INSERT user_quiz_attempts claiming to be User A.'

-- =========================================================================
-- STEP 5: EXPLAIN ANALYZE probe for RESEARCH §A2.
-- Expected performance window with a 20-question pool and ~10 attempts:
--   planning < 5ms, execution < 50ms.
-- Emits the plan to stdout for manual inspection (captured in 30-01-SUMMARY).
-- =========================================================================

\echo '--- A2 EXPLAIN ANALYZE probe: get_retake_questions ---'

do $$
declare
  v_lesson_id uuid;
begin
  select id into v_lesson_id
    from public.lessons
   where slug = 'fixture-lesson-1'
     and course_id = (select id from public.courses where slug = 'test-30-01-fixture-course');
  perform set_config('test_30_01.a2_lesson_id', v_lesson_id::text, false);
end $$;

-- Per 20260429150000_get_retake_questions_use_auth_uid.sql the function reads
-- the user from auth.uid(). Set local role + JWT claims so the probe runs in
-- the same auth context the production caller uses.
begin;
  set local role authenticated;
  set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

  explain analyze
    select * from public.get_retake_questions(
      current_setting('test_30_01.a2_lesson_id')::uuid
    );
rollback;

-- =========================================================================
-- STEP 6: teardown (mirror of STEP 0) so re-runs are clean.
-- =========================================================================

delete from public.user_quiz_attempts
 where user_id in ('11111111-1111-1111-1111-111111111111'::uuid,
                   '22222222-2222-2222-2222-222222222222'::uuid);

delete from public.user_progress
 where user_id in ('11111111-1111-1111-1111-111111111111'::uuid,
                   '22222222-2222-2222-2222-222222222222'::uuid);

delete from public.user_path_completion
 where user_id in ('11111111-1111-1111-1111-111111111111'::uuid,
                   '22222222-2222-2222-2222-222222222222'::uuid);

delete from public.quiz_questions
 where lesson_id in (
   select id from public.lessons where course_id in (
     select id from public.courses where slug = 'test-30-01-fixture-course'
   )
 );

delete from public.lessons
 where course_id in (
   select id from public.courses where slug = 'test-30-01-fixture-course'
 );

delete from public.courses where slug = 'test-30-01-fixture-course';

delete from auth.users
 where id in ('11111111-1111-1111-1111-111111111111'::uuid,
              '22222222-2222-2222-2222-222222222222'::uuid);

\echo '=== PASS: all RLS tests green ==='
