-- Issue #42 (PR A): widen comparison_run_competitors.menu_status CHECK
-- to admit the 'no_menu' value.
--
-- The pipeline sets this status when a competitor has no menu_url. It keeps
-- "no menu on file" apart from 'error' (a menu file that could not be read).
--
-- Idempotent + transaction-safe.

BEGIN;

-- Drop the explicitly-named constraint first.
ALTER TABLE public.comparison_run_competitors
  DROP CONSTRAINT IF EXISTS comparison_run_competitors_menu_status_check;

-- Belt-and-braces: drop any inline CHECK that still has the prior allowlist.
DO $$
DECLARE
  inline_constraint_name text;
BEGIN
  SELECT conname
    INTO inline_constraint_name
    FROM pg_constraint
   WHERE conrelid = 'public.comparison_run_competitors'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) ILIKE
       '%menu_status%pending%reading%ok%error%skipped_mso%'
   LIMIT 1;
  IF inline_constraint_name IS NOT NULL THEN
    EXECUTE format(
      'ALTER TABLE public.comparison_run_competitors DROP CONSTRAINT %I',
      inline_constraint_name
    );
  END IF;
END $$;

ALTER TABLE public.comparison_run_competitors
  ADD CONSTRAINT comparison_run_competitors_menu_status_check
  CHECK (menu_status IN (
    'pending','reading','ok','error','skipped_mso',
    'no_menu'
  ));

COMMIT;
