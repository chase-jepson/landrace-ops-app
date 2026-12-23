-- One free report per email and store in 30 days. Server use only.

BEGIN;

CREATE TABLE IF NOT EXISTS free_tier_attempts (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_lower            text NOT NULL,
  home_dispensary_id     text NOT NULL,
  run_id                 uuid REFERENCES comparison_runs(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  created_at_day         date GENERATED ALWAYS AS ((created_at AT TIME ZONE 'UTC')::date) STORED,
  UNIQUE (email_lower, home_dispensary_id, created_at_day)
);

CREATE INDEX IF NOT EXISTS idx_free_tier_attempts_lookup
  ON free_tier_attempts (email_lower, home_dispensary_id, created_at DESC);

ALTER TABLE free_tier_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS free_tier_attempts_admin_select ON free_tier_attempts;
CREATE POLICY free_tier_attempts_admin_select ON free_tier_attempts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.user_id = (select auth.uid()) AND up.role = 'admin'
    )
  );

COMMENT ON TABLE free_tier_attempts IS
  'Phase 32 / Plan 32-11: D-29 30-day free-teaser gate. Internal-only bookkeeping.';

COMMIT;
