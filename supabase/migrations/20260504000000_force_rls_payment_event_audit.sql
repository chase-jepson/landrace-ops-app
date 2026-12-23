-- Force row level security on payment_event_audit. See ADR 0008.

drop policy if exists payment_event_audit_owner_role_all on public.payment_event_audit;
create policy payment_event_audit_owner_role_all on public.payment_event_audit
  for all to postgres
  using (true) with check (true);
alter table public.payment_event_audit force row level security;
