-- Move payments to a processor-neutral schema.

begin;

drop table if exists public.stripe_webhook_events;
drop table if exists public.stripe_payments;

alter table public.comparison_runs
  drop column if exists stripe_session_id;
alter table public.comparison_runs
  add column external_session_id text;

alter table public.user_course_access
  drop column if exists stripe_session_id;
alter table public.user_course_access
  add column external_session_id text;

create table if not exists public.payments (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users(id),
  run_id                uuid null references public.comparison_runs(id),
  course_id             uuid null references public.courses(id),
  org_id                uuid null references public.organizations(id),
  org_plan_tier         text null check (org_plan_tier in ('single-store','multi-store')),
  processor             text not null check (processor in ('authorize_net')),
  external_session_id   text,
  external_payment_id   text,
  external_charge_id    text,
  card_last4            text,
  amount_cents          integer not null,
  currency              text not null default 'USD',
  status                text not null check (status in ('pending','paid','refunded','failed')),
  refund_reason         text,
  webhook_events        jsonb not null default '[]'::jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

alter table public.payments add constraint payments_one_target_check
  check (
    (run_id is not null)::int
    + (course_id is not null)::int
    + (org_id is not null)::int = 1
  );
alter table public.payments add constraint payments_org_plan_check
  check ((org_id is null) = (org_plan_tier is null));

create index if not exists idx_payments_user
  on public.payments(user_id);
create index if not exists idx_payments_run
  on public.payments(run_id) where run_id is not null;
create index if not exists idx_payments_course
  on public.payments(course_id) where course_id is not null;
create unique index if not exists idx_payments_external_session
  on public.payments(processor, external_session_id)
  where external_session_id is not null;
create index if not exists idx_payments_status_created
  on public.payments(status, created_at desc);

create table if not exists public.payment_webhook_events (
  processor          text not null,
  external_event_id  text not null,
  event_type         text not null,
  received_at        timestamptz not null default now(),
  primary key (processor, external_event_id)
);

alter table public.payments enable row level security;
create policy payments_owner_select on public.payments
  for select using (auth.uid() = user_id);
create policy payments_admin_select on public.payments
  for select using (public.is_admin());
grant select on public.payments to authenticated;
grant select, insert, update, delete on public.payments to service_role;

alter table public.payment_webhook_events enable row level security;
grant select, insert on public.payment_webhook_events to service_role;

insert into public.feature_flags (key, value, description)
values (
  'payments_enabled',
  'false'::jsonb,
  'Phase 36: gates all paid CTAs (Market Scan + Academy). Free tier independent of this flag. Flip on after Authorize.net merchant approval + sandbox smoke.'
)
on conflict (key) do nothing;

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

  -- revenue per hour from payments (replaces stripe_payments block; no guard needed)
  INSERT INTO public.metrics_hourly (metric, hour_bucket, value)
  SELECT
    'revenue_cents_total',
    date_trunc('hour', created_at),
    COALESCE(sum(amount_cents), 0)::numeric
  FROM public.payments
  WHERE created_at >= now() - interval '2 hours'
    AND status = 'paid'
  GROUP BY 2
  ON CONFLICT (metric, hour_bucket) DO UPDATE
    SET value = EXCLUDED.value, computed_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.rollup_hourly() FROM PUBLIC;

COMMENT ON FUNCTION public.rollup_hourly() IS
  'Phase 36: incremental + idempotent rollup of last 2h of events/page_views/errors/revenue into metrics_hourly. Revenue now reads from payments (status=paid) instead of stripe_payments. Scheduled by pg_cron in 20260426021000.';

commit;
