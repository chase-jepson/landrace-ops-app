-- Add columns that the comparison pipeline writes. Every statement is safe to
-- repeat.

BEGIN;

ALTER TABLE comparison_runs
  ADD COLUMN IF NOT EXISTS stripe_session_id text;

ALTER TABLE comparison_run_competitors
  ADD COLUMN IF NOT EXISTS menu_status text;
ALTER TABLE comparison_run_competitors
  ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE comparison_run_competitors
  ADD COLUMN IF NOT EXISTS distance_miles numeric;
ALTER TABLE comparison_run_competitors
  ADD COLUMN IF NOT EXISTS rank_in_run integer;

CREATE UNIQUE INDEX IF NOT EXISTS idx_comp_run_comp_unique
  ON comparison_run_competitors (run_id, dispensary_id);

COMMIT;
