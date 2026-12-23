-- Issue #134: persist parsed image dimensions on image_probe_cache.
--
-- The HEAD-probe pass already records broken/not-broken per URL. #134
-- extends it: for non-broken images we fetch the first ~32KB via a Range
-- GET and parse the format header (PNG IHDR / JPEG SOF / WebP VP8 chunks)
-- to recover width + height. Operators shipping 100x100 thumbnails (pass
-- the broken check, pass the placeholder check, still look terrible on a
-- product card) are now flagged.
--
-- New columns - all nullable so legacy cache rows + probes-that-failed
-- before the GET stay valid:
--   width    : parsed image width in px, or null when parse failed.
--   height   : parsed image height in px, or null when parse failed.
--   low_res  : convenience flag = (width < 400 OR height < 400). Computed
--              by the application during the probe rather than as a
--              GENERATED column so the parser stays the single source of
--              truth for the 400px threshold.
--
-- Same security model as the rest of image_probe_cache: server-side only,
-- RLS + FORCE on, postgres-role carve-out from the original migration
-- still grants the writer.
alter table public.image_probe_cache
    add column if not exists width int,
    add column if not exists height int,
    add column if not exists low_res boolean;
