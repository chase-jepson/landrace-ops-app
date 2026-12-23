-- Issue #17: capture operator sentiment on lessons + courses so content QA
-- can prioritize updates before cert pass-rate drift surfaces the problem.
--
-- Two tables, both own-row writes from supabase-js with the user's auth JWT.
-- No FastAPI write path -> Path A (FORCE without postgres carve-out).
--
-- lesson_feedback: one row per (user, lesson). Re-submitting overwrites
-- (upsert) so the table reflects current sentiment, not a stream of edits.
-- course_feedback: same shape, one row per (user, course). Captured on the
-- last-lesson mastery-check result screen.
--
-- Both tables intentionally exclude any IP / user-agent columns - we're
-- collecting product feedback, not running an audit log.

-- =========================================================================
-- 1. lesson_feedback
-- =========================================================================
create table if not exists public.lesson_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  rating smallint not null check (rating in (-1, 1)),
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, lesson_id)
);

-- =========================================================================
-- 2. course_feedback
-- =========================================================================
create table if not exists public.course_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, course_id)
);

-- =========================================================================
-- Indexes - QA reads will sort by created_at to find recent low-rated entries
-- and filter by lesson_id / course_id to see all feedback for one slug.
-- =========================================================================
create index if not exists training_lesson_feedback_lesson_idx
  on public.lesson_feedback (lesson_id, created_at desc);

create index if not exists training_course_feedback_course_idx
  on public.course_feedback (course_id, created_at desc);

-- =========================================================================
-- RLS - own-row read, own-row insert, own-row update. Same shape as
-- user_progress; the `(select auth.uid())` wrapping is ~2x faster than
-- bare auth.uid() (30-RESEARCH Pitfall 2).
-- =========================================================================

alter table public.lesson_feedback enable row level security;

drop policy if exists "lesson_feedback_own_select" on public.lesson_feedback;
create policy "lesson_feedback_own_select"
  on public.lesson_feedback
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "lesson_feedback_own_insert" on public.lesson_feedback;
create policy "lesson_feedback_own_insert"
  on public.lesson_feedback
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "lesson_feedback_own_update" on public.lesson_feedback;
create policy "lesson_feedback_own_update"
  on public.lesson_feedback
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter table public.course_feedback enable row level security;

drop policy if exists "course_feedback_own_select" on public.course_feedback;
create policy "course_feedback_own_select"
  on public.course_feedback
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "course_feedback_own_insert" on public.course_feedback;
create policy "course_feedback_own_insert"
  on public.course_feedback
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "course_feedback_own_update" on public.course_feedback;
create policy "course_feedback_own_update"
  on public.course_feedback
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- =========================================================================
-- FORCE - sensitive-table discipline per ADR-0008. No FastAPI / asyncpg
-- writes -> Path A (no postgres carve-out needed).
-- =========================================================================
alter table public.lesson_feedback force row level security;
alter table public.course_feedback force row level security;

-- =========================================================================
-- Grants - RLS gates row access; grants gate the SQL verb itself.
-- =========================================================================
grant select, insert, update on public.lesson_feedback to authenticated;
grant select, insert, update on public.course_feedback to authenticated;
