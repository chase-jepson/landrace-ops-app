-- Covering index for the public map data.

CREATE INDEX IF NOT EXISTS idx_dispensaries_geojson_cover
  ON public.dispensaries (state, city, id)
  INCLUDE (name, license_type, type, latitude, longitude)
  WHERE latitude IS NOT NULL
    AND longitude IS NOT NULL
    AND type IS DISTINCT FROM 'delivery';
