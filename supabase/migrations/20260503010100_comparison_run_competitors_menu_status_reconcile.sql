-- Make the menu columns of comparison_run_competitors the same in every
-- environment: defaults, not null, and the status check.

DO $$
BEGIN
  -- 1. Backfill missing values so the NOT NULL adds don't fail.
  UPDATE public.comparison_run_competitors
     SET menu_status = 'pending'
   WHERE menu_status IS NULL;

  UPDATE public.comparison_run_competitors
     SET distance_miles = 0
   WHERE distance_miles IS NULL;

  UPDATE public.comparison_run_competitors
     SET rank_in_run = 1
   WHERE rank_in_run IS NULL;

  -- Defensive guard: any rows whose menu_status is outside the strict
  -- CHECK list should abort the migration so the owner can decide how to
  -- migrate them (rather than silently coercing).
  IF EXISTS (
    SELECT 1
    FROM public.comparison_run_competitors
    WHERE menu_status IS NOT NULL
      AND menu_status NOT IN (
        'pending','reading','ok','error','skipped_mso'
      )
  ) THEN
    RAISE EXCEPTION
      'comparison_run_competitors has menu_status values outside the strict CHECK list. Manual cleanup required before applying this migration.';
  END IF;
END $$;

ALTER TABLE public.comparison_run_competitors
  ALTER COLUMN menu_status SET DEFAULT 'pending';

ALTER TABLE public.comparison_run_competitors
  ALTER COLUMN menu_status SET NOT NULL;

ALTER TABLE public.comparison_run_competitors
  ALTER COLUMN distance_miles SET NOT NULL;

ALTER TABLE public.comparison_run_competitors
  ALTER COLUMN rank_in_run SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'comparison_run_competitors_menu_status_check'
      AND conrelid = 'public.comparison_run_competitors'::regclass
  ) AND NOT EXISTS (
    -- Fresh-DB inline CHECK ships without a stable name; check by
    -- definition to avoid duplicate constraints with different names.
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.comparison_run_competitors'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%menu_status%pending%reading%ok%error%skipped_mso%'
  ) THEN
    ALTER TABLE public.comparison_run_competitors
      ADD CONSTRAINT comparison_run_competitors_menu_status_check
      CHECK (menu_status IN (
        'pending','reading','ok','error','skipped_mso'
      ));
  END IF;
END $$;
