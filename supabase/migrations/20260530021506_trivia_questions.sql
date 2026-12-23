-- Landrace Trivia question bank. The questions are not in this repository.

create table public.trivia_questions (
  id              text primary key,
  game            text not null check (game in ('cannabis_knowledge', 'retail_operations')),
  topic           text not null,
  specialty       text not null,
  audience        text not null check (audience in ('frontline', 'manager', 'both')),
  difficulty      text not null check (difficulty in ('easy', 'medium', 'hard')),
  stem            text not null,
  options         jsonb not null,
  correct_index   integer not null check (correct_index between 0 and 3),
  explanation     text not null,
  source_course   text not null,
  source_lesson   text not null,
  time_sensitive  boolean not null default false,
  image_url       text,
  tts_url         text,
  retired_at      timestamptz,
  created_at      timestamptz not null default now()
);

create index trivia_questions_game_difficulty_idx
  on public.trivia_questions (game, difficulty)
  where retired_at is null;

create index trivia_questions_game_topic_idx
  on public.trivia_questions (game, topic)
  where retired_at is null;

-- Force RLS (Path A from ADR 0008). Reads happen via Next.js server components
-- using the authenticated supabase-js client, which bypasses FORCE for the
-- service role and respects RLS for player JWTs. Writes happen only via
-- the seeder (service role) and admin tools.
alter table public.trivia_questions enable row level security;
alter table public.trivia_questions force row level security;

-- Public read access for active questions. The bank is not secret content;
-- the live host pulls it via supabase-js to drive the game.
create policy trivia_questions_read_active on public.trivia_questions
  for select to authenticated, anon
  using (retired_at is null);
