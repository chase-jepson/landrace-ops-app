-- Force row level security on the payment and entitlement tables, with an
-- explicit policy for the server role. See ADR 0008.

drop policy if exists payments_owner_role_all on public.payments;
create policy payments_owner_role_all on public.payments
  for all to postgres
  using (true) with check (true);
alter table public.payments force row level security;

drop policy if exists payment_webhook_events_owner_role_all on public.payment_webhook_events;
create policy payment_webhook_events_owner_role_all on public.payment_webhook_events
  for all to postgres
  using (true) with check (true);
alter table public.payment_webhook_events force row level security;

drop policy if exists comparison_runs_owner_role_all on public.comparison_runs;
create policy comparison_runs_owner_role_all on public.comparison_runs
  for all to postgres
  using (true) with check (true);
alter table public.comparison_runs force row level security;

drop policy if exists user_course_access_owner_role_all on public.user_course_access;
create policy user_course_access_owner_role_all on public.user_course_access
  for all to postgres
  using (true) with check (true);
alter table public.user_course_access force row level security;
