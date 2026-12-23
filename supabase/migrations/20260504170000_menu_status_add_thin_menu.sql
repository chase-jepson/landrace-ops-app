-- Issue #46: widen comparison_run_competitors.menu_status CHECK to admit
-- 'thin_menu'.
--
-- A competitor menu with fewer than MIN_VIABLE_PRODUCTS (50) products gets
-- status='thin_menu', and the next-nearest dispensary takes its place. This keeps
-- a small menu apart from 'no_menu' (no menu on file) and 'error' (a
-- menu file that could not be read).
--
-- Pattern mirrors 20260504010100_menu_status_add_no_menu.sql.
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
       '%menu_status%pending%reading%ok%error%skipped_mso%no_menu%'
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
    'no_menu','thin_menu'
  ));

COMMIT;
