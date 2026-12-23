-- Issue #42 (PR A): add a menu URL to dispensaries.
--
-- menu_url points to the CSV file that holds the store's menu, as
-- local://<file>.csv. The API reads the file from LOCAL_MENU_DIR.
--
-- ADR-0007 discipline:
--   - add column IF NOT EXISTS  → idempotent re-apply.
--   - No BEGIN/COMMIT             → supabase wraps the file in its own tx.
--   - No CONCURRENTLY             → not applicable to ALTER TABLE.

alter table public.dispensaries
  add column if not exists menu_url text;

comment on column public.dispensaries.menu_url is
  'The CSV file that holds this store''s menu, as local://<file>.csv. The API '
  'reads it from LOCAL_MENU_DIR. NULL allowed.';
