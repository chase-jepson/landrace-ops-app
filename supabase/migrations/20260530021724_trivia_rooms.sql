-- Landrace Trivia rooms. One row per host-created game session.

create table public.trivia_rooms (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null unique check (code ~ '^LAND-[A-Z0-9]{6}$'),
  host_user_id        uuid not null references auth.users(id) on delete cascade,
  game                text not null check (game in ('cannabis_knowledge', 'retail_operations')),
  status              text not null default 'lobby' check (status in ('lobby', 'live', 'paused', 'ended', 'expired')),
  team_assignment     text not null check (team_assignment in ('auto_balance', 'auto_by_role', 'free_pick')),
  music_enabled       boolean not null default false,
  late_join_allowed   boolean not null default false,
  current_ordinal     integer not null default 0 check (current_ordinal between 0 and 21),
  current_phase       text not null default 'lobby' check (current_phase in ('lobby', 'question', 'reveal', 'leaderboard', 'wrapup', 'tiebreak')),
  settings            jsonb not null default '{}'::jsonb,
  started_at          timestamptz,
  ended_at            timestamptz,
  expires_at          timestamptz not null default (now() + interval '24 hours'),
  created_at          timestamptz not null default now()
);

create index trivia_rooms_status_idx on public.trivia_rooms (status) where status in ('lobby', 'live', 'paused');
create index trivia_rooms_host_idx on public.trivia_rooms (host_user_id);

-- Force RLS with owner-role carve-out (Path B from ADR 0008) because the
-- FastAPI scoring service writes here as the postgres role.
drop policy if exists trivia_rooms_owner_role_all on public.trivia_rooms;
create policy trivia_rooms_owner_role_all on public.trivia_rooms
  for all to postgres
  using (true) with check (true);

alter table public.trivia_rooms enable row level security;
alter table public.trivia_rooms force row level security;

-- The host can read and update their own rooms.
create policy trivia_rooms_host_read on public.trivia_rooms
  for select to authenticated
  using (host_user_id = auth.uid());

create policy trivia_rooms_host_update on public.trivia_rooms
  for update to authenticated
  using (host_user_id = auth.uid())
  with check (host_user_id = auth.uid());

-- Anyone with the room code can SELECT a non-expired room (needed for the
-- join flow). The join endpoint validates the code before exposing the row.
create policy trivia_rooms_anon_read_by_code on public.trivia_rooms
  for select to anon, authenticated
  using (status != 'expired' and expires_at > now());
