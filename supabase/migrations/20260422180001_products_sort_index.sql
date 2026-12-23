-- Plan 29-14 Option D: composite index, split into its own migration
-- because CREATE INDEX CONCURRENTLY can't run inside a pipeline.
CREATE INDEX IF NOT EXISTS idx_products_default_sort
  ON products (
    sort_category_lower NULLS LAST,
    sort_brand_lower    NULLS LAST,
    sort_name_lower,
    id
  );
