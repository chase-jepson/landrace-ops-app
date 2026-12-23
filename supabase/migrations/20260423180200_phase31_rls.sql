-- Row level security for Market Scan. Users read their own runs. Later
-- migrations replace some of these policies.

BEGIN;

ALTER TABLE comparison_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS comparison_runs_own_select ON comparison_runs;
CREATE POLICY comparison_runs_own_select ON comparison_runs
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS comparison_runs_own_insert ON comparison_runs;
CREATE POLICY comparison_runs_own_insert ON comparison_runs
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS comparison_runs_admin_select ON comparison_runs;
CREATE POLICY comparison_runs_admin_select ON comparison_runs
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles p
      WHERE p.user_id = (SELECT auth.uid())
        AND p.role = 'admin'
    )
  );

ALTER TABLE comparison_run_competitors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS comp_run_competitors_parent_select ON comparison_run_competitors;
CREATE POLICY comp_run_competitors_parent_select ON comparison_run_competitors
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM comparison_runs r
      WHERE r.id = comparison_run_competitors.run_id
        AND r.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS comp_run_competitors_admin_select ON comparison_run_competitors;
CREATE POLICY comp_run_competitors_admin_select ON comparison_run_competitors
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles p
      WHERE p.user_id = (SELECT auth.uid()) AND p.role = 'admin'
    )
  );

ALTER TABLE comparison_run_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS comp_run_scores_parent_select ON comparison_run_scores;
CREATE POLICY comp_run_scores_parent_select ON comparison_run_scores
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM comparison_runs r
      WHERE r.id = comparison_run_scores.run_id
        AND r.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS comp_run_scores_admin_select ON comparison_run_scores;
CREATE POLICY comp_run_scores_admin_select ON comparison_run_scores
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles p
      WHERE p.user_id = (SELECT auth.uid()) AND p.role = 'admin'
    )
  );

ALTER TABLE stripe_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stripe_payments_own_select ON stripe_payments;
CREATE POLICY stripe_payments_own_select ON stripe_payments
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS stripe_payments_admin_select ON stripe_payments;
CREATE POLICY stripe_payments_admin_select ON stripe_payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles p
      WHERE p.user_id = (SELECT auth.uid()) AND p.role = 'admin'
    )
  );

ALTER TABLE csv_parses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS csv_parses_own_select ON csv_parses;
CREATE POLICY csv_parses_own_select ON csv_parses
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS csv_parses_own_insert ON csv_parses;
CREATE POLICY csv_parses_own_insert ON csv_parses
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS csv_parses_own_delete ON csv_parses;
CREATE POLICY csv_parses_own_delete ON csv_parses
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

COMMIT;
