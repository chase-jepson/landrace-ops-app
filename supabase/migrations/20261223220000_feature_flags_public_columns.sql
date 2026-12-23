-- Visitors can read every feature_flags column except description.
--
-- The site reads only `key` and `value` through the visitor's session. The
-- grant is per column, so a new column needs its own grant to be readable.

begin;

revoke select on public.feature_flags from anon, authenticated;

grant select (key, value, tags, scope, updated_at, updated_by, is_public)
  on public.feature_flags to anon, authenticated;

commit;
