-- Only the server may run refresh_user_metrics(). Callers: the pg_cron job,
-- which runs as the owner, and the user-metrics-refresh Edge Function.

begin;

revoke execute on function public.refresh_user_metrics() from public, anon, authenticated;
grant execute on function public.refresh_user_metrics() to service_role;

commit;
