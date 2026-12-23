-- Location and search indexes for Market Scan.

BEGIN;

CREATE INDEX IF NOT EXISTS idx_dispensaries_earth
  ON dispensaries
  USING gist (ll_to_earth(latitude, longitude))
  WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dispensaries_state_city
  ON dispensaries(state, city)
  WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

COMMIT;
