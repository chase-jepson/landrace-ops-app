-- Issue #52: grant service_role write access to workbook tables.
--
-- Same pattern as 20260425000000_training_service_role_grants.sql.
-- The previous workbook migration created RLS policies + table grants
-- for anon and authenticated, but did NOT grant anything to service_role.
-- the course seeder connects as service_role to upsert prompts,
-- and was failing with "permission denied for table workbook_prompts".
--
-- Grants are independent of RLS — service_role bypasses RLS via BYPASSRLS
-- but still needs table-level verb privileges to issue the SQL at all.
--
-- workbook_responses gets full grants too: future admin tooling
-- (manager-side review UI, support troubleshooting) will read learner
-- responses via service_role.

grant select, insert, update, delete on public.workbook_prompts to service_role;
grant select, insert, update, delete on public.workbook_responses to service_role;
