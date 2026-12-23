-- Add a salted IP hash to the free-tier gate. No raw IP address is stored.

BEGIN;

ALTER TABLE public.free_tier_attempts
  ADD COLUMN IF NOT EXISTS ip_hash text;

CREATE INDEX IF NOT EXISTS idx_free_tier_attempts_ip_day
  ON public.free_tier_attempts (ip_hash, created_at_day)
  WHERE ip_hash IS NOT NULL;

COMMENT ON COLUMN public.free_tier_attempts.ip_hash IS
  'sha256 hex of (remote_ip + IP_HASH_PEPPER). Phase 35 F-12 IP rate-limit dimension.';

COMMIT;
