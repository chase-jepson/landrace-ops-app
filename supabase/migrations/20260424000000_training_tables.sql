-- Phase 30 Plan 30-01: training platform core tables (6 NEW tables).
--
-- Scope: creates courses, lessons, quiz_questions, user_progress,
--        user_quiz_attempts, user_path_completion. Does NOT touch
--        public.user_profiles — that table already exists from Phase 29
--        (20260422000000_user_profiles.sql + 20260423141000_*_default_views.sql)
--        and is ALTERed in 20260424000004_user_profiles_training_cols.sql.
--
-- Notes:
--   - No BEGIN/COMMIT: `supabase db push` wraps each file in a transaction.
--   - All indexes are plain CREATE INDEX (tables empty at apply time — no
--     CONCURRENTLY needed, and db push forbids it anyway).
--   - user_quiz_attempts.question_id FK is ON DELETE RESTRICT (A3) so
--     re-seeding quiz_questions cannot cascade-wipe attempt history.
--   - quiz_questions.retired_at is the soft-delete column (A3).

-- =========================================================================
-- 1. courses
-- =========================================================================
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  type text not null check (type in ('core','role','standalone')),
  role_slug text,
  is_prerequisite boolean not null default false,
  description text,
  "order" integer not null,
  created_at timestamptz not null default now()
);

-- =========================================================================
-- 2. lessons
-- =========================================================================
create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  slug text not null,
  title text not null,
  summary text,
  content_md text,
  key_takeaways jsonb not null default '[]'::jsonb,
  estimated_minutes integer,
  "order" integer not null,
  created_at timestamptz not null default now(),
  unique (course_id, slug)
);

-- =========================================================================
-- 3. quiz_questions (with retired_at soft-delete per A3)
-- =========================================================================
create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  question text not null,
  options jsonb not null,
  correct_index integer not null check (correct_index between 0 and 3),
  explanation text,
  "order" integer not null,
  retired_at timestamptz
);

-- =========================================================================
-- 4. user_progress
-- =========================================================================
create table if not exists public.user_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  passed boolean not null default false,
  best_score numeric,
  attempt_count integer not null default 0,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, lesson_id)
);

-- =========================================================================
-- 5. user_quiz_attempts (append-only audit log; question_id ON DELETE RESTRICT)
-- =========================================================================
create table if not exists public.user_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  question_id uuid not null references public.quiz_questions(id) on delete restrict,
  chosen_index integer not null,
  is_correct boolean not null,
  attempt_number integer not null,
  attempted_at timestamptz not null default now()
);

-- =========================================================================
-- 6. user_path_completion (course-level completion — drives certificates)
-- =========================================================================
create table if not exists public.user_path_completion (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  completed_at timestamptz not null default now(),
  unique (user_id, course_id)
);

-- =========================================================================
-- Indexes — `training_*_idx` prefix keeps these distinct from catalog indexes.
-- =========================================================================

-- courses
create index if not exists training_courses_type_idx
  on public.courses (type);

create index if not exists training_courses_role_slug_idx
  on public.courses (role_slug)
  where role_slug is not null;

-- lessons
create index if not exists training_lessons_course_id_idx
  on public.lessons (course_id);

create index if not exists training_lessons_order_idx
  on public.lessons (course_id, "order");

-- quiz_questions (non-retired pool — retake fn + UI reads)
create index if not exists training_quiz_questions_lesson_id_idx
  on public.quiz_questions (lesson_id)
  where retired_at is null;

-- user_progress
create index if not exists training_user_progress_user_id_idx
  on public.user_progress (user_id);

create index if not exists training_user_progress_updated_idx
  on public.user_progress (user_id, updated_at desc); -- continue-where-you-left-off

-- user_quiz_attempts
create index if not exists training_user_quiz_attempts_user_lesson_idx
  on public.user_quiz_attempts (user_id, lesson_id, attempt_number desc);

create index if not exists training_user_quiz_attempts_question_idx
  on public.user_quiz_attempts (question_id); -- retake fn lookup

-- user_path_completion
create index if not exists training_user_path_completion_user_idx
  on public.user_path_completion (user_id);
