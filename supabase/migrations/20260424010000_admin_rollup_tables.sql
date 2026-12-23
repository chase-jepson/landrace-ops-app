-- Phase 33 (Plan 33-03) — KPI rollup target tables (D-04).
-- Pre-aggregated metrics that back /admin KPI cards + 7-day sparklines.
-- Functions + pg_cron schedules land in plan 33-08.
BEGIN;

CREATE TABLE IF NOT EXISTS public.metrics_hourly (
  metric       text NOT NULL,
  hour_bucket  timestamptz NOT NULL,
  value        numeric NOT NULL,
  computed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (metric, hour_bucket)
);
CREATE INDEX IF NOT EXISTS idx_metrics_hourly_bucket ON public.metrics_hourly (hour_bucket DESC);

CREATE TABLE IF NOT EXISTS public.metrics_daily (
  metric       text NOT NULL,
  day          date NOT NULL,
  value        numeric NOT NULL,
  computed_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (metric, day)
);
CREATE INDEX IF NOT EXISTS idx_metrics_daily_day ON public.metrics_daily (day DESC);

ALTER TABLE public.metrics_hourly ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.metrics_hourly FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS metrics_hourly_admin ON public.metrics_hourly;
CREATE POLICY metrics_hourly_admin ON public.metrics_hourly
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

ALTER TABLE public.metrics_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.metrics_daily FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS metrics_daily_admin ON public.metrics_daily;
CREATE POLICY metrics_daily_admin ON public.metrics_daily
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

COMMIT;
