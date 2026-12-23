-- Phase 33 (Plan 33-08) -- Rollup functions (D-04). Incremental + idempotent.
-- Depends on: 20260424001000_admin_telemetry.sql (events, page_views, errors),
--             20260424010000_admin_rollup_tables.sql (metrics_hourly, metrics_daily),
--             20260424041000_admin_alert_state.sql (alert state for SC #13 math).
-- Pattern: only re-process the last 2 hours / 2 days. ON CONFLICT DO UPDATE makes
-- re-runs safe and cheap. KPI queries in plan 33-09 read these rollup tables.

BEGIN;

CREATE OR REPLACE FUNCTION public.rollup_hourly()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- events by event_type, last 2 hours
  INSERT INTO public.metrics_hourly (metric, hour_bucket, value)
  SELECT
    'events_count_' || event_type,
    date_trunc('hour', occurred_at),
    count(*)::numeric
  FROM public.events
  WHERE occurred_at >= now() - interval '2 hours'
  GROUP BY 1, 2
  ON CONFLICT (metric, hour_bucket) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();

  -- events total per hour
  INSERT INTO public.metrics_hourly (metric, hour_bucket, value)
  SELECT
    'events_count_total',
    date_trunc('hour', occurred_at),
    count(*)::numeric
  FROM public.events
  WHERE occurred_at >= now() - interval '2 hours'
  GROUP BY 2
  ON CONFLICT (metric, hour_bucket) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();

  -- page_views total per hour
  INSERT INTO public.metrics_hourly (metric, hour_bucket, value)
  SELECT
    'page_views_total',
    date_trunc('hour', occurred_at),
    count(*)::numeric
  FROM public.page_views
  WHERE occurred_at >= now() - interval '2 hours'
  GROUP BY 2
  ON CONFLICT (metric, hour_bucket) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();

  -- errors by level, last 2 hours
  INSERT INTO public.metrics_hourly (metric, hour_bucket, value)
  SELECT
    'errors_count_' || level,
    date_trunc('hour', occurred_at),
    count(*)::numeric
  FROM public.errors
  WHERE occurred_at >= now() - interval '2 hours'
  GROUP BY 1, 2
  ON CONFLICT (metric, hour_bucket) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();

  -- revenue per hour from stripe_payments (guarded; table may be absent in some envs)
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'stripe_payments') THEN
    INSERT INTO public.metrics_hourly (metric, hour_bucket, value)
    SELECT
      'revenue_cents_total',
      date_trunc('hour', created_at),
      COALESCE(sum(amount_cents), 0)::numeric
    FROM public.stripe_payments
    WHERE created_at >= now() - interval '2 hours'
      AND status = 'succeeded'
    GROUP BY 2
    ON CONFLICT (metric, hour_bucket) DO UPDATE
      SET value = EXCLUDED.value, computed_at = now();
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rollup_daily()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Sum hourly buckets into daily rollup, last 2 days (handles late hourly upserts + DST edges).
  INSERT INTO public.metrics_daily (metric, day, value)
  SELECT
    metric,
    hour_bucket::date AS day,
    sum(value)
  FROM public.metrics_hourly
  WHERE hour_bucket >= (now() - interval '2 days')
  GROUP BY metric, hour_bucket::date
  ON CONFLICT (metric, day) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();

  -- DAU: distinct user_id per day from events, last 2 days
  INSERT INTO public.metrics_daily (metric, day, value)
  SELECT
    'dau',
    occurred_at::date,
    count(DISTINCT user_id)::numeric
  FROM public.events
  WHERE occurred_at >= (now() - interval '2 days')
    AND user_id IS NOT NULL
  GROUP BY occurred_at::date
  ON CONFLICT (metric, day) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();

  -- Signups in last 2 days
  INSERT INTO public.metrics_daily (metric, day, value)
  SELECT
    'signups',
    occurred_at::date,
    count(*)::numeric
  FROM public.events
  WHERE occurred_at >= (now() - interval '2 days')
    AND event_type = 'signup'
  GROUP BY occurred_at::date
  ON CONFLICT (metric, day) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.rollup_hourly() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rollup_daily()  FROM PUBLIC;

COMMENT ON FUNCTION public.rollup_hourly() IS
  'Phase 33 D-04: incremental + idempotent rollup of last 2h of events/page_views/errors/revenue into metrics_hourly. Scheduled by pg_cron in 20260426021000.';
COMMENT ON FUNCTION public.rollup_daily() IS
  'Phase 33 D-04: incremental + idempotent rollup of last 2d of hourly metrics into metrics_daily, plus DAU + signups. Scheduled by pg_cron in 20260426021000.';

COMMIT;
