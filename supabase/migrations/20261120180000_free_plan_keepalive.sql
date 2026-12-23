-- Heartbeat table and function, so that a scheduled job can keep a small
-- database active, and a weekly cleanup of old job logs.

create table if not exists public.keepalive_heartbeat (
  id smallint primary key default 1 check (id = 1),
  pinged_at timestamptz not null default now(),
  ping_count bigint not null default 0
);

comment on table public.keepalive_heartbeat is
  'Single-row heartbeat written by keepalive_ping() so the Free-plan project never sits idle for 7 days.';

alter table public.keepalive_heartbeat enable row level security;
revoke all on public.keepalive_heartbeat from anon, authenticated;

create or replace function public.keepalive_ping()
returns timestamptz
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.keepalive_heartbeat (id, pinged_at, ping_count)
  values (1, now(), 1)
  on conflict (id) do update
    set pinged_at = excluded.pinged_at,
        ping_count = public.keepalive_heartbeat.ping_count + 1
  returning pinged_at;
$$;

revoke all on function public.keepalive_ping() from public, anon, authenticated;
grant execute on function public.keepalive_ping() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'admin_alerts_tick') then
    perform cron.unschedule('admin_alerts_tick');
  end if;
end
$$;

select cron.schedule(
  'purge_cron_run_details',
  '0 3 * * 0',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
