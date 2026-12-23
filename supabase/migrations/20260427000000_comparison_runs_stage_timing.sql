-- Phase 35 punchlist (33-17 deviation cleanup) — per-stage timing on
-- comparison_runs.
--
-- Phase 33-17 originally proposed read_ms / score_ms / render_ms +
-- queued_at / finished_at. Those columns didn't exist on the deployed
-- table, so the /admin/reports/[id] page shipped computing queue_wait_ms
-- / work_ms / total_ms via EXTRACT(EPOCH FROM ...) on existing
-- timestamps. Per the 33-17 SUMMARY: "the page shape will not change
-- when those columns land."
--
-- This migration lands the three integer columns. The pipeline executor
-- writes them at stage boundaries (api/services/pipeline/executor.py).
-- The /admin/reports/{run_id} endpoint now prefers the real values
-- (COALESCE) and falls back to the timestamp arithmetic for runs that
-- predate this migration.
--
-- Idempotent — safe to re-run.

BEGIN;

ALTER TABLE public.comparison_runs
  ADD COLUMN IF NOT EXISTS read_ms integer,
  ADD COLUMN IF NOT EXISTS score_ms  integer,
  ADD COLUMN IF NOT EXISTS render_ms integer;

COMMENT ON COLUMN public.comparison_runs.read_ms IS
  'Wall-clock ms spent in the menu-reading stage (step 3). Written by '
  'api.services.pipeline.executor at stage exit. NULL on runs that '
  'predate the 33-17 cleanup migration.';

COMMENT ON COLUMN public.comparison_runs.score_ms IS
  'Wall-clock ms spent in the scoring stage (step 5). Written by '
  'api.services.pipeline.executor at stage exit. NULL on older runs.';

COMMENT ON COLUMN public.comparison_runs.render_ms IS
  'Wall-clock ms spent persisting the combined report (step 6). Written '
  'by api.services.pipeline.executor at stage exit. NULL on older runs.';

COMMIT;
