-- Issue #52 - Operations Academy per-course workbook (pilot: role-buyer).
--
-- Two new tables:
--   - workbook_prompts: the questions a course author writes per lesson.
--     Read pattern mirrors quiz_questions: anon+authenticated SELECT
--     (catalog surface wants to advertise workbook coverage even to
--     logged-out visitors). Write path is seed-only via the schema-owner
--     postgres role (the course seeder), so FORCE RLS + an
--     explicit "to postgres" carve-out per ADR 0008.
--   - workbook_responses: the learner's saved answers. Strict per-user
--     scoping (read/insert/update only own rows). FastAPI PDF export
--     reads via the asyncpg pool as schema-owner postgres, so same
--     carve-out applies. service-role JWT (web-next server actions)
--     bypasses FORCE via BYPASSRLS — that's the autosave write path.
--
-- ADR-0007 / ADR-0008 discipline:
--   - drop policy IF EXISTS for idempotent re-apply.
--   - No BEGIN/COMMIT (supabase wraps the file in its own tx).
--   - FORCE + "to postgres" makes the schema-owner bypass audit-explicit.

-- ============================================================================
-- workbook_prompts
-- ============================================================================

create table if not exists public.workbook_prompts (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  "order" int not null,
  prompt_type text not null check (
    prompt_type in ('text_long', 'text_short', 'multi_select', 'scale_1_5')
  ),
  prompt_md text not null,
  helper_md text,
  options jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (lesson_id, "order")
);

create index if not exists workbook_prompts_by_lesson
  on public.workbook_prompts (lesson_id, "order");

alter table public.workbook_prompts enable row level security;

grant select on public.workbook_prompts to anon, authenticated;

drop policy if exists workbook_prompts_read_public on public.workbook_prompts;
create policy workbook_prompts_read_public
  on public.workbook_prompts
  for select
  to anon, authenticated
  using (true);

-- FORCE RLS + postgres carve-out (Path B): The course seeder upserts
-- via the asyncpg pool as schema-owner postgres.
drop policy if exists workbook_prompts_owner_role_all on public.workbook_prompts;
create policy workbook_prompts_owner_role_all on public.workbook_prompts
  for all to postgres
  using (true) with check (true);
alter table public.workbook_prompts force row level security;

-- ============================================================================
-- workbook_responses
-- ============================================================================

create table if not exists public.workbook_responses (
  user_id uuid not null references auth.users(id) on delete cascade,
  prompt_id uuid not null references public.workbook_prompts(id) on delete cascade,
  response jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, prompt_id)
);

create index if not exists workbook_responses_by_user
  on public.workbook_responses (user_id);

alter table public.workbook_responses enable row level security;

grant select, insert, update, delete on public.workbook_responses to authenticated;

drop policy if exists workbook_responses_read_own on public.workbook_responses;
create policy workbook_responses_read_own
  on public.workbook_responses
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists workbook_responses_insert_own on public.workbook_responses;
create policy workbook_responses_insert_own
  on public.workbook_responses
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists workbook_responses_update_own on public.workbook_responses;
create policy workbook_responses_update_own
  on public.workbook_responses
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists workbook_responses_delete_own on public.workbook_responses;
create policy workbook_responses_delete_own
  on public.workbook_responses
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- FORCE RLS + postgres carve-out (Path B): api/routers/workbook_export.py
-- reads via the asyncpg pool as schema-owner postgres when generating PDFs.
drop policy if exists workbook_responses_owner_role_all on public.workbook_responses;
create policy workbook_responses_owner_role_all on public.workbook_responses
  for all to postgres
  using (true) with check (true);
alter table public.workbook_responses force row level security;
