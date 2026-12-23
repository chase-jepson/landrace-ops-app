-- Limit the size of the properties column on the telemetry tables.

BEGIN;

ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_properties_size_check;
ALTER TABLE public.events
  ADD CONSTRAINT events_properties_size_check
  CHECK (octet_length(properties::text) <= 4096);

ALTER TABLE public.page_views
  DROP CONSTRAINT IF EXISTS page_views_referrer_size_check;
ALTER TABLE public.page_views
  ADD CONSTRAINT page_views_referrer_size_check
  CHECK (octet_length(coalesce(referrer, '')) <= 2048);

ALTER TABLE public.errors
  DROP CONSTRAINT IF EXISTS errors_properties_size_check;
ALTER TABLE public.errors
  ADD CONSTRAINT errors_properties_size_check
  CHECK (octet_length(properties::text) <= 4096);

COMMIT;
