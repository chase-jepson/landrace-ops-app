-- Table grants for the admin tables. Row level security still decides access.

BEGIN;

GRANT SELECT ON public.metrics_hourly TO authenticated;
GRANT SELECT ON public.metrics_daily TO authenticated;

GRANT SELECT, INSERT ON public.admin_audit_log TO authenticated;

GRANT SELECT, UPDATE ON public.alert_conditions_state TO authenticated;

GRANT SELECT ON public.identity_stitches TO authenticated;
GRANT INSERT ON public.identity_stitches TO anon, authenticated;

COMMIT;
