-- Phase 33 (Plan 33-03) — Runtime feature flags (D-05).
-- Read-through by FastAPI (Realtime) + Cloudflare Workers (10s poll).
-- Admin toggles propagate ≤10s globally.
BEGIN;

CREATE TABLE IF NOT EXISTS public.feature_flags (
  key          text PRIMARY KEY,
  value        jsonb NOT NULL,
  description  text,
  tags         text[] NOT NULL DEFAULT '{}',
  scope        text NOT NULL DEFAULT 'global' CHECK (scope IN ('global')),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid REFERENCES auth.users(id)
);

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flags FORCE ROW LEVEL SECURITY;

-- Admins can read + write
DROP POLICY IF EXISTS feature_flags_admin ON public.feature_flags;
CREATE POLICY feature_flags_admin ON public.feature_flags
  FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- All authenticated + anon users can READ (flag values are non-sensitive)
DROP POLICY IF EXISTS feature_flags_read_all ON public.feature_flags;
CREATE POLICY feature_flags_read_all ON public.feature_flags
  FOR SELECT TO authenticated, anon USING (true);

-- Publish to Realtime so FastAPI subscribers see live updates.
-- Idempotent guard: skip if already on the publication.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'feature_flags'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.feature_flags';
  END IF;
END $$;

-- Seed the known flags from D-05 with default OFF
INSERT INTO public.feature_flags (key, value, description)
VALUES
  ('disable_paid_runs',           'false'::jsonb, 'Emergency kill-switch for Phase 32 paid comparison runs'),
  ('disable_new_signups',         'false'::jsonb, 'Block new user signups at /signup')
ON CONFLICT (key) DO NOTHING;

COMMIT;
