-- One precomputed row of metrics per user for the admin user list. Triggers
-- keep it current, and an hourly job rebuilds it.

CREATE TABLE IF NOT EXISTS public.user_metrics (
  user_id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email              text,
  display_name       text,
  role               text,
  signup_at          timestamptz,
  last_active_at     timestamptz,
  tools_used         text[]      NOT NULL DEFAULT '{}',
  total_spend_cents  bigint      NOT NULL DEFAULT 0,
  refreshed_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_metrics_last_active
  ON public.user_metrics (last_active_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_user_metrics_total_spend
  ON public.user_metrics (total_spend_cents DESC);

CREATE INDEX IF NOT EXISTS idx_user_metrics_signup_at
  ON public.user_metrics (signup_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_user_metrics_email_lower
  ON public.user_metrics (lower(email));

ALTER TABLE public.user_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_metrics FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_metrics_owner_role_all ON public.user_metrics;
CREATE POLICY user_metrics_owner_role_all ON public.user_metrics
  FOR ALL TO postgres
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS user_metrics_admin_select ON public.user_metrics;
CREATE POLICY user_metrics_admin_select ON public.user_metrics
  FOR SELECT TO authenticated
  USING (public.is_admin());

INSERT INTO public.user_metrics (
  user_id, email, display_name, role, signup_at,
  last_active_at, tools_used, total_spend_cents, refreshed_at
)
SELECT
  u.id,
  u.email,
  p.display_name,
  p.role,
  u.created_at,
  ev_agg.last_active_at,
  COALESCE(ev_agg.tools_used, ARRAY[]::text[]),
  COALESCE(pay_agg.total_spend_cents, 0),
  now()
FROM auth.users u
LEFT JOIN public.user_profiles p ON p.user_id = u.id
LEFT JOIN LATERAL (
  SELECT
    max(e.occurred_at) AS last_active_at,
    array_agg(DISTINCT e.surface) FILTER (WHERE e.surface IS NOT NULL) AS tools_used
  FROM public.events e
  WHERE e.user_id = u.id
) ev_agg ON true
LEFT JOIN LATERAL (
  SELECT sum(amount_cents)::bigint AS total_spend_cents
  FROM public.payments sp
  WHERE sp.user_id = u.id AND sp.status = 'paid'
) pay_agg ON true
ON CONFLICT (user_id) DO UPDATE
  SET email             = EXCLUDED.email,
      display_name      = EXCLUDED.display_name,
      role              = EXCLUDED.role,
      signup_at         = EXCLUDED.signup_at,
      last_active_at    = EXCLUDED.last_active_at,
      tools_used        = EXCLUDED.tools_used,
      total_spend_cents = EXCLUDED.total_spend_cents,
      refreshed_at      = now();

CREATE OR REPLACE FUNCTION public.refresh_user_metrics()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_count int;
BEGIN
  WITH src AS (
    SELECT
      u.id AS user_id,
      u.email,
      p.display_name,
      p.role,
      u.created_at AS signup_at,
      ev_agg.last_active_at,
      COALESCE(ev_agg.tools_used, ARRAY[]::text[]) AS tools_used,
      COALESCE(pay_agg.total_spend_cents, 0) AS total_spend_cents
    FROM auth.users u
    LEFT JOIN public.user_profiles p ON p.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT
        max(e.occurred_at) AS last_active_at,
        array_agg(DISTINCT e.surface) FILTER (WHERE e.surface IS NOT NULL) AS tools_used
      FROM public.events e
      WHERE e.user_id = u.id
    ) ev_agg ON true
    LEFT JOIN LATERAL (
      SELECT sum(amount_cents)::bigint AS total_spend_cents
      FROM public.payments sp
      WHERE sp.user_id = u.id AND sp.status = 'paid'
    ) pay_agg ON true
  )
  INSERT INTO public.user_metrics (
    user_id, email, display_name, role, signup_at,
    last_active_at, tools_used, total_spend_cents, refreshed_at
  )
  SELECT
    user_id, email, display_name, role, signup_at,
    last_active_at, tools_used, total_spend_cents, now()
  FROM src
  ON CONFLICT (user_id) DO UPDATE
    SET email             = EXCLUDED.email,
        display_name      = EXCLUDED.display_name,
        role              = EXCLUDED.role,
        signup_at         = EXCLUDED.signup_at,
        last_active_at    = EXCLUDED.last_active_at,
        tools_used        = EXCLUDED.tools_used,
        total_spend_cents = EXCLUDED.total_spend_cents,
        refreshed_at      = now();

  -- Reap rows whose user_id no longer exists (deleted auth.users row;
  -- ON DELETE CASCADE on the FK already handles the per-user case but
  -- the cron is the safety net).
  DELETE FROM public.user_metrics um
  WHERE NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = um.user_id
  );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.refresh_user_metrics() TO service_role;

CREATE OR REPLACE FUNCTION public.user_metrics_on_event_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.user_metrics (user_id, last_active_at, tools_used)
  VALUES (
    NEW.user_id,
    NEW.occurred_at,
    CASE WHEN NEW.surface IS NULL THEN ARRAY[]::text[] ELSE ARRAY[NEW.surface] END
  )
  ON CONFLICT (user_id) DO UPDATE
    SET last_active_at = greatest(
          public.user_metrics.last_active_at, NEW.occurred_at
        ),
        tools_used = (
          SELECT array_agg(DISTINCT s)
          FROM unnest(public.user_metrics.tools_used ||
            CASE WHEN NEW.surface IS NULL THEN ARRAY[]::text[]
                 ELSE ARRAY[NEW.surface] END) AS s
          WHERE s IS NOT NULL
        );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_metrics_on_event_insert ON public.events;
CREATE TRIGGER user_metrics_on_event_insert
  AFTER INSERT ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.user_metrics_on_event_insert();

CREATE OR REPLACE FUNCTION public.user_metrics_on_payment_paid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF NEW.user_id IS NULL OR NEW.amount_cents IS NULL THEN
    RETURN NEW;
  END IF;
  -- Only fire when this row is now-paid AND was-not-paid.
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'paid' THEN
      RETURN NEW;
    END IF;
  ELSE
    IF NEW.status <> 'paid' OR OLD.status = 'paid' THEN
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO public.user_metrics (user_id, total_spend_cents)
  VALUES (NEW.user_id, NEW.amount_cents)
  ON CONFLICT (user_id) DO UPDATE
    SET total_spend_cents = public.user_metrics.total_spend_cents + NEW.amount_cents;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_metrics_on_payment_paid ON public.payments;
CREATE TRIGGER user_metrics_on_payment_paid
  AFTER INSERT OR UPDATE OF status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.user_metrics_on_payment_paid();

CREATE OR REPLACE FUNCTION public.user_metrics_on_auth_user_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  INSERT INTO public.user_metrics (user_id, email, signup_at)
  VALUES (NEW.id, NEW.email, NEW.created_at)
  ON CONFLICT (user_id) DO UPDATE
    SET email     = EXCLUDED.email,
        signup_at = EXCLUDED.signup_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_metrics_on_auth_user_insert ON auth.users;
CREATE TRIGGER user_metrics_on_auth_user_insert
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.user_metrics_on_auth_user_insert();

CREATE OR REPLACE FUNCTION public.user_metrics_on_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  INSERT INTO public.user_metrics (user_id, display_name, role)
  VALUES (NEW.user_id, NEW.display_name, NEW.role)
  ON CONFLICT (user_id) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        role         = EXCLUDED.role;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_metrics_on_profile_change ON public.user_profiles;
CREATE TRIGGER user_metrics_on_profile_change
  AFTER INSERT OR UPDATE OF display_name, role ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.user_metrics_on_profile_change();

COMMENT ON TABLE public.user_metrics IS
  'Denormalized per-user metrics powering /admin/users + /admin/users/[id]. Refreshed hourly by the user-metrics-refresh Edge Function and topped up in real time by triggers on events / payments / auth.users / user_profiles. Reads MUST go through this table; do not re-derive aggregates from auth.users JOIN events.';
