-- State explicitly that public roles cannot read payment_webhook_events.

create policy no_public_access
  on public.payment_webhook_events
  for all
  to anon, authenticated
  using (false)
  with check (false);
