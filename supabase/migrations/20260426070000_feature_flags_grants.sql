-- Table grants for feature_flags. Row level security still decides access.

BEGIN;

GRANT SELECT ON public.feature_flags TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.feature_flags TO authenticated;

DO $$
DECLARE
  seq_name text;
BEGIN
  FOR seq_name IN
    SELECT s.relname
    FROM pg_class s
      JOIN pg_depend d ON d.objid = s.oid
      JOIN pg_class t ON d.refobjid = t.oid
    WHERE s.relkind = 'S'
      AND t.relname = 'feature_flags'
      AND t.relnamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO authenticated', seq_name);
  END LOOP;
END$$;

COMMIT;
