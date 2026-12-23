-- Market Scan tables: runs, competitors, scores, payments, and
-- parsed menus. Later migrations replace stripe_payments.
-- Columns that point to dispensaries or brands are text, like those keys.

BEGIN;

CREATE EXTENSION IF NOT EXISTS cube;
CREATE EXTENSION IF NOT EXISTS earthdistance;

ALTER TABLE dispensaries
  ADD COLUMN IF NOT EXISTS owner_brand_id text NULL;

CREATE INDEX IF NOT EXISTS idx_dispensaries_owner_brand
  ON dispensaries(owner_brand_id)
  WHERE owner_brand_id IS NOT NULL;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS home_dispensary_id text NULL REFERENCES dispensaries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS role text NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_home_dispensary
  ON user_profiles(home_dispensary_id)
  WHERE home_dispensary_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_user_profiles_role
  ON user_profiles(role)
  WHERE role IS NOT NULL;

CREATE TABLE IF NOT EXISTS comparison_runs (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  home_dispensary_id     text NOT NULL,        -- text to match dispensaries.id; app-layer validated
  status                 text NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending','paid','reading','scoring','completed','failed','refunded')),
  tier                   text NOT NULL DEFAULT 'free'
                           CHECK (tier IN ('free','paid')),
  menu_source_type       text CHECK (menu_source_type IN ('csv')),
  rubric_version         text NOT NULL,        -- D-10: {git_sha}:{weights_hash}, locked at create
  error_code             text,                 -- set when status='failed'
  error_message          text,
  competitors_read    integer NOT NULL DEFAULT 0,
  competitors_total      integer NOT NULL DEFAULT 0,
  teaser_score           numeric(5,2),         -- free-tier single-number result
  full_report_json       jsonb,                -- paid-tier result payload (leaderboard, dims, tips)
  created_at             timestamptz NOT NULL DEFAULT now(),
  started_at             timestamptz,          -- set when status moves to 'reading'
  completed_at           timestamptz,          -- set when status='completed' or 'failed' or 'refunded'
  expires_at             timestamptz,          -- D-27: free-tier results expire after 7 days
  emails_sent            jsonb NOT NULL DEFAULT '[]'::jsonb  -- Plan 32-09: append-only audit of sent emails
);
CREATE INDEX IF NOT EXISTS idx_comparison_runs_user ON comparison_runs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comparison_runs_status ON comparison_runs(status)
  WHERE status IN ('pending','paid','reading','scoring');
CREATE INDEX IF NOT EXISTS idx_comparison_runs_home_disp ON comparison_runs(home_dispensary_id);

CREATE TABLE IF NOT EXISTS comparison_run_competitors (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id                uuid NOT NULL REFERENCES comparison_runs(id) ON DELETE CASCADE,
  dispensary_id         text NOT NULL REFERENCES dispensaries(id) ON DELETE RESTRICT,
  distance_miles        numeric(6,2) NOT NULL,    -- computed via earth_distance in miles
  rank_in_run           integer NOT NULL,         -- 1 = closest
  menu_status         text NOT NULL DEFAULT 'pending'
                          CHECK (menu_status IN ('pending','reading','ok','error','skipped_mso')),
  menu_read_started_at     timestamptz,
  menu_read_at   timestamptz,
  product_count         integer NOT NULL DEFAULT 0,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, dispensary_id)
);
CREATE INDEX IF NOT EXISTS idx_comp_run_competitors_run ON comparison_run_competitors(run_id);
CREATE INDEX IF NOT EXISTS idx_comp_run_competitors_disp ON comparison_run_competitors(dispensary_id);
CREATE INDEX IF NOT EXISTS idx_comp_run_competitors_status ON comparison_run_competitors(menu_status);

CREATE TABLE IF NOT EXISTS comparison_run_scores (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id                uuid NOT NULL REFERENCES comparison_runs(id) ON DELETE CASCADE,
  dispensary_id         text NOT NULL REFERENCES dispensaries(id) ON DELETE RESTRICT,
  dimension             text NOT NULL
                          CHECK (dimension IN (
                            'metadata_completeness','content_quality','pricing_competitiveness',
                            'polish_hygiene','catalog_breadth','freshness_activity',
                            'merchandising','compliance_signals',
                            'overall'
                          )),
  raw_score             numeric(6,3) NOT NULL,          -- 0-100
  normalized_score      numeric(6,3) NOT NULL,          -- 0-100 after cohort normalization
  weight                numeric(5,4) NOT NULL,          -- weight applied (from rubric_version)
  evidence_json         jsonb,                          -- dimension-specific breakdown (what failed/passed)
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, dispensary_id, dimension)
);
CREATE INDEX IF NOT EXISTS idx_comp_run_scores_run_disp ON comparison_run_scores(run_id, dispensary_id);
CREATE INDEX IF NOT EXISTS idx_comp_run_scores_dimension ON comparison_run_scores(dimension);

CREATE TABLE IF NOT EXISTS stripe_payments (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  run_id                uuid REFERENCES comparison_runs(id) ON DELETE SET NULL,
  home_dispensary_id    text,                            -- text to match dispensaries.id; denormalized for rerun-price lookup
  stripe_session_id     text NOT NULL UNIQUE,
  stripe_payment_intent_id text UNIQUE,
  stripe_charge_id      text,
  amount_cents          integer NOT NULL,               -- 1000 for first run, 500 for re-run (D-26)
  currency              text NOT NULL DEFAULT 'usd',
  status                text NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending','succeeded','failed','refunded','canceled')),
  refund_reason         text,                            -- 'quality_gate_failed' per D-28, 'user_requested', etc.
  webhook_events        jsonb NOT NULL DEFAULT '[]'::jsonb,  -- append-only audit of all webhook events received
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stripe_payments_user ON stripe_payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stripe_payments_intent ON stripe_payments(stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stripe_payments_run ON stripe_payments(run_id)
  WHERE run_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS csv_parses (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  menu_json             jsonb,                           -- normalized menu payload for Plan 32-07 handoff
  created_at            timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX IF NOT EXISTS idx_csv_parses_user ON csv_parses(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_csv_parses_expires ON csv_parses(expires_at);

COMMIT;
