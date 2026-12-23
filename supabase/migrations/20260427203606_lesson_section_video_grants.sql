-- Grants for the new training-videos tables. RLS gates row visibility, but
-- Postgres GRANT must also allow the SQL verb. Pattern matches
-- 20260427100000_phase36_payments_processor_swap.sql and other recent
-- service_role/authenticated grant migrations.

-- lesson_section_videos: signed-in users read it. Only the service role writes.
grant select on public.lesson_section_videos to authenticated;
grant select, insert, update, delete on public.lesson_section_videos to service_role;

-- lesson_section_completions: per-user gating state. Authenticated users
-- read/insert their own rows (RLS enforces ownership). Service role manages
-- the table but does not normally write.
grant select, insert on public.lesson_section_completions to authenticated;
grant select, insert, update, delete on public.lesson_section_completions to service_role;
