-- Keep comparison history when a dispensary is deleted: clear the pointer
-- instead of blocking the delete.

ALTER TABLE public.comparison_run_competitors
  ALTER COLUMN dispensary_id DROP NOT NULL;

DO $$
DECLARE
  v_delete_action char;
BEGIN
  SELECT confdeltype
    INTO v_delete_action
    FROM pg_constraint
   WHERE conrelid = 'public.comparison_run_competitors'::regclass
     AND contype = 'f'
     AND conkey = (
       SELECT array_agg(attnum ORDER BY attnum)
         FROM pg_attribute
        WHERE attrelid = 'public.comparison_run_competitors'::regclass
          AND attname = 'dispensary_id'
     );

  -- 'r' = RESTRICT, 'n' = SET NULL. Only rewrite if not already SET NULL.
  IF v_delete_action IS NOT NULL AND v_delete_action <> 'n' THEN
    -- Find the existing FK constraint name and drop it.
    EXECUTE (
      SELECT 'ALTER TABLE public.comparison_run_competitors DROP CONSTRAINT '
             || quote_ident(conname)
        FROM pg_constraint
       WHERE conrelid = 'public.comparison_run_competitors'::regclass
         AND contype = 'f'
         AND conkey = (
           SELECT array_agg(attnum ORDER BY attnum)
             FROM pg_attribute
            WHERE attrelid = 'public.comparison_run_competitors'::regclass
              AND attname = 'dispensary_id'
         )
       LIMIT 1
    );

    ALTER TABLE public.comparison_run_competitors
      ADD CONSTRAINT comparison_run_competitors_dispensary_id_fkey
      FOREIGN KEY (dispensary_id) REFERENCES public.dispensaries(id)
      ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'comparison_run_competitors_run_id_dispensary_id_key'
       AND conrelid = 'public.comparison_run_competitors'::regclass
  ) THEN
    ALTER TABLE public.comparison_run_competitors
      DROP CONSTRAINT comparison_run_competitors_run_id_dispensary_id_key;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS comparison_run_competitors_run_disp_unique
  ON public.comparison_run_competitors (run_id, dispensary_id)
  WHERE dispensary_id IS NOT NULL;

ALTER TABLE public.comparison_run_scores
  ALTER COLUMN dispensary_id DROP NOT NULL;

DO $$
DECLARE
  v_delete_action char;
BEGIN
  SELECT confdeltype
    INTO v_delete_action
    FROM pg_constraint
   WHERE conrelid = 'public.comparison_run_scores'::regclass
     AND contype = 'f'
     AND conkey = (
       SELECT array_agg(attnum ORDER BY attnum)
         FROM pg_attribute
        WHERE attrelid = 'public.comparison_run_scores'::regclass
          AND attname = 'dispensary_id'
     );

  IF v_delete_action IS NOT NULL AND v_delete_action <> 'n' THEN
    EXECUTE (
      SELECT 'ALTER TABLE public.comparison_run_scores DROP CONSTRAINT '
             || quote_ident(conname)
        FROM pg_constraint
       WHERE conrelid = 'public.comparison_run_scores'::regclass
         AND contype = 'f'
         AND conkey = (
           SELECT array_agg(attnum ORDER BY attnum)
             FROM pg_attribute
            WHERE attrelid = 'public.comparison_run_scores'::regclass
              AND attname = 'dispensary_id'
         )
       LIMIT 1
    );

    ALTER TABLE public.comparison_run_scores
      ADD CONSTRAINT comparison_run_scores_dispensary_id_fkey
      FOREIGN KEY (dispensary_id) REFERENCES public.dispensaries(id)
      ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'comparison_run_scores_run_id_dispensary_id_dimension_key'
       AND conrelid = 'public.comparison_run_scores'::regclass
  ) THEN
    ALTER TABLE public.comparison_run_scores
      DROP CONSTRAINT comparison_run_scores_run_id_dispensary_id_dimension_key;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS comparison_run_scores_run_disp_dim_unique
  ON public.comparison_run_scores (run_id, dispensary_id, dimension)
  WHERE dispensary_id IS NOT NULL;
