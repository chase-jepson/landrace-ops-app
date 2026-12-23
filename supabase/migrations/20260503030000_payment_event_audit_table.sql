-- One row for each payment event, with a unique event ID per payment.
-- Public roles have no access.

begin;

create table if not exists public.payment_event_audit (
  id                  uuid primary key default gen_random_uuid(),
  payment_id          uuid not null references public.payments(id) on delete cascade,
  processor_event_id  text not null,
  event_type          text,
  payload             jsonb,
  created_at          timestamptz not null default now(),
  constraint payment_event_audit_unique
    unique (payment_id, processor_event_id)
);

create index if not exists idx_payment_event_audit_payment_created
  on public.payment_event_audit (payment_id, created_at desc);

alter table public.payment_event_audit enable row level security;

grant select, insert on public.payment_event_audit to service_role;

commit;
