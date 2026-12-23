-- Per-user gating state for training videos. One row per
-- (user_id, lesson_slug, section_slug). RLS: a user can only read/insert
-- their own rows.

create table if not exists public.lesson_section_completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_slug text not null,
  section_slug text not null,
  completed_at timestamptz not null default now(),
  primary key (user_id, lesson_slug, section_slug)
);

create index if not exists lesson_section_completions_by_user_lesson
  on public.lesson_section_completions (user_id, lesson_slug);

alter table public.lesson_section_completions enable row level security;

create policy "users read own section completions"
  on public.lesson_section_completions for select
  using (auth.uid() = user_id);

create policy "users insert own section completions"
  on public.lesson_section_completions for insert
  with check (auth.uid() = user_id);
