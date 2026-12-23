-- Performance hardening 2026-04-29: rewrite RLS policies that call
-- auth.uid() directly so it's wrapped in (select ...).
--
-- Per Supabase's RLS perf guide: bare auth.uid() in a policy expression
-- gets re-evaluated for every row. Wrapping it in `(select auth.uid())`
-- lets the planner mark it stable-per-query and evaluate once. Big win
-- on tables that grow into the thousands of rows; harmless on tiny ones.
--
-- Policies fixed:
--   - lesson_section_completions: insert + select
--   - payments: payments_owner_select

drop policy if exists "users insert own section completions"
  on public.lesson_section_completions;
create policy "users insert own section completions"
  on public.lesson_section_completions
  for insert
  with check ((select auth.uid()) = user_id);

drop policy if exists "users read own section completions"
  on public.lesson_section_completions;
create policy "users read own section completions"
  on public.lesson_section_completions
  for select
  using ((select auth.uid()) = user_id);

drop policy if exists payments_owner_select on public.payments;
create policy payments_owner_select
  on public.payments
  for select
  using ((select auth.uid()) = user_id);
