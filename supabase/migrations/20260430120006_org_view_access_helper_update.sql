-- Phase 30.2 Wave 0 - Documentation marker.
--
-- The application-side access helper (web-next/lib/training/access.ts) was
-- updated in this branch to filter organization_members rows where
-- deactivated_at is not null when computing paid-tier access. This file is
-- a no-op DDL marker so the change is visible in the migration log.
--
-- Behavior contract:
--   - Active member of org with active plan_tier  -> "granted"
--   - Deactivated member of org with active plan  -> "paywall"
--   - The seat is NOT freed by deactivation; organization_members row stays.

select 1;
