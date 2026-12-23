-- Quiz questions need a signed-in user. A later migration opens the free
-- course.

BEGIN;

DROP POLICY IF EXISTS "quiz_questions_read_public" ON public.quiz_questions;

CREATE POLICY "quiz_questions_read_authenticated"
  ON public.quiz_questions
  FOR SELECT TO authenticated
  USING (true);

-- The answer key (correct_index, explanation) is not in this list. Only
-- record_quiz_attempt() returns it, after a complete attempt.
REVOKE SELECT ON public.quiz_questions FROM anon, authenticated;
GRANT SELECT (id, lesson_id, question, options, "order", retired_at)
  ON public.quiz_questions TO authenticated;

COMMIT;
