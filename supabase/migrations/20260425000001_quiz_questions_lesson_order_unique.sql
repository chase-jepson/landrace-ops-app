-- Phase 30: add unique constraint on (lesson_id, "order") for quiz_questions.
--
-- The seed script (the course seeder) does:
--   sb.table("quiz_questions").upsert(rows, on_conflict="lesson_id,order")
-- which requires a UNIQUE (or PRIMARY KEY) index over those exact columns.
-- The original 20260424000000_training_tables migration created the table
-- without this constraint — auto-incrementing id is the only unique key.
--
-- The seed never inserts the same (lesson_id, order) twice in one run, but
-- without this constraint Postgres rejects the ON CONFLICT clause with 42P10.
-- Adding it makes seed re-runs idempotent (re-runs update content in place
-- via primary key (lesson_id, order) rather than appending duplicates).

alter table public.quiz_questions
  add constraint quiz_questions_lesson_id_order_key unique (lesson_id, "order");
