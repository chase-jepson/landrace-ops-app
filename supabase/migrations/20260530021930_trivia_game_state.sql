-- Landrace Trivia per-game state tables.
-- All force-RLS with owner-role carve-out (FastAPI writes as postgres role).

-- Teams within a room.
create table public.trivia_teams (
  id                 uuid primary key default gen_random_uuid(),
  room_id            uuid not null references public.trivia_rooms(id) on delete cascade,
  name               text not null,
  avatar             text not null,
  captain_player_id  uuid,
  score              integer not null default 0,
  speed_correct_count integer not null default 0,
  speed_total_time_ms integer not null default 0,
  is_ready           boolean not null default false,
  created_at         timestamptz not null default now(),
  unique (room_id, name)
);

create index trivia_teams_room_idx on public.trivia_teams (room_id);

-- Players in a room. anon_session_token gates Realtime access for non-logged-in players.
create table public.trivia_players (
  id                  uuid primary key default gen_random_uuid(),
  room_id             uuid not null references public.trivia_rooms(id) on delete cascade,
  team_id             uuid references public.trivia_teams(id) on delete set null,
  user_id             uuid references auth.users(id) on delete set null,
  anon_session_token  text,
  display_name        text not null,
  declared_role       text,
  joined_at           timestamptz not null default now(),
  last_seen_at        timestamptz not null default now(),
  check (user_id is not null or anon_session_token is not null)
);

create index trivia_players_room_idx on public.trivia_players (room_id);
create index trivia_players_team_idx on public.trivia_players (team_id);
create index trivia_players_session_idx on public.trivia_players (anon_session_token);

-- Add the FK that closes the captain cycle, deferred so the tables can be
-- created in any order.
alter table public.trivia_teams
  add constraint trivia_teams_captain_fk
  foreign key (captain_player_id) references public.trivia_players(id) on delete set null;

-- The sequence of questions a room plays (frozen at start so reconnects work).
create table public.trivia_question_sequence (
  room_id      uuid not null references public.trivia_rooms(id) on delete cascade,
  ordinal      integer not null check (ordinal between 1 and 21),
  question_id  text not null references public.trivia_questions(id),
  round        integer not null check (round between 1 and 5),
  slot         integer not null check (slot between 1 and 5),
  is_speed     boolean not null default false,
  is_tiebreaker boolean not null default false,
  primary key (room_id, ordinal)
);

-- A team's answer to a question.
create table public.trivia_answers (
  id                  uuid primary key default gen_random_uuid(),
  room_id             uuid not null references public.trivia_rooms(id) on delete cascade,
  team_id             uuid not null references public.trivia_teams(id) on delete cascade,
  ordinal             integer not null,
  chosen_index        integer not null check (chosen_index between 0 and 3),
  captain_player_id   uuid references public.trivia_players(id) on delete set null,
  locked_at           timestamptz not null default now(),
  time_to_lock_ms     integer,
  is_correct          boolean not null,
  points_awarded      integer not null default 0,
  unique (room_id, team_id, ordinal)
);

create index trivia_answers_room_idx on public.trivia_answers (room_id);

-- Silent teammate suggestions (for captain's tally).
create table public.trivia_suggestions (
  room_id      uuid not null references public.trivia_rooms(id) on delete cascade,
  team_id      uuid not null references public.trivia_teams(id) on delete cascade,
  ordinal      integer not null,
  player_id    uuid not null references public.trivia_players(id) on delete cascade,
  chosen_index integer not null check (chosen_index between 0 and 3),
  suggested_at timestamptz not null default now(),
  primary key (room_id, ordinal, player_id)
);

-- Owner-role carve-out for FastAPI scoring service.
do $$
declare
  t text;
begin
  for t in select unnest(array['trivia_teams', 'trivia_players', 'trivia_question_sequence', 'trivia_answers', 'trivia_suggestions'])
  loop
    execute format('drop policy if exists %I_owner_role_all on public.%I;', t, t);
    execute format('create policy %I_owner_role_all on public.%I for all to postgres using (true) with check (true);', t, t);
    execute format('alter table public.%I enable row level security;', t);
    execute format('alter table public.%I force row level security;', t);
  end loop;
end $$;

-- Host can read everything in their rooms.
create policy trivia_teams_host_read on public.trivia_teams
  for select to authenticated
  using (exists (select 1 from public.trivia_rooms r where r.id = room_id and r.host_user_id = auth.uid()));

create policy trivia_players_host_read on public.trivia_players
  for select to authenticated
  using (exists (select 1 from public.trivia_rooms r where r.id = room_id and r.host_user_id = auth.uid()));

create policy trivia_question_sequence_host_read on public.trivia_question_sequence
  for select to authenticated
  using (exists (select 1 from public.trivia_rooms r where r.id = room_id and r.host_user_id = auth.uid()));

create policy trivia_answers_host_read on public.trivia_answers
  for select to authenticated
  using (exists (select 1 from public.trivia_rooms r where r.id = room_id and r.host_user_id = auth.uid()));

create policy trivia_suggestions_host_read on public.trivia_suggestions
  for select to authenticated
  using (exists (select 1 from public.trivia_rooms r where r.id = room_id and r.host_user_id = auth.uid()));

-- Players can read their own room's teams roster (so the lobby + horse race work).
create policy trivia_teams_player_read on public.trivia_teams
  for select to anon, authenticated
  using (exists (select 1 from public.trivia_rooms r where r.id = room_id and r.status != 'expired'));

create policy trivia_players_player_read on public.trivia_players
  for select to anon, authenticated
  using (exists (select 1 from public.trivia_rooms r where r.id = room_id and r.status != 'expired'));

-- Players never read trivia_question_sequence directly; the host broadcasts it.
-- Players never read trivia_answers directly; reveals are broadcast.
-- Players never read trivia_suggestions; captains see their tally via broadcast.
