-- Denormalized sort keys on products, kept current by triggers, with one
-- composite index for the default catalog sort. See ADR 0004.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS sort_category_lower text,
  ADD COLUMN IF NOT EXISTS sort_brand_lower    text,
  ADD COLUMN IF NOT EXISTS sort_name_lower     text;

UPDATE products p
SET sort_category_lower = lower(c.name),
    sort_brand_lower    = lower(b.name),
    sort_name_lower     = lower(p.name)
FROM categories c, brands b
WHERE c.id = p.category_id
  AND b.id = p.brand_id
  AND (p.sort_name_lower IS NULL
       OR p.sort_category_lower IS DISTINCT FROM lower(c.name)
       OR p.sort_brand_lower    IS DISTINCT FROM lower(b.name)
       OR p.sort_name_lower     IS DISTINCT FROM lower(p.name));

UPDATE products
SET sort_name_lower = lower(name)
WHERE sort_name_lower IS NULL;

CREATE OR REPLACE FUNCTION products_sync_sort_cols() RETURNS trigger AS $$
BEGIN
  NEW.sort_name_lower := lower(NEW.name);

  IF NEW.category_id IS NOT NULL THEN
    SELECT lower(name) INTO NEW.sort_category_lower
    FROM categories WHERE id = NEW.category_id;
  ELSE
    NEW.sort_category_lower := NULL;
  END IF;

  IF NEW.brand_id IS NOT NULL THEN
    SELECT lower(name) INTO NEW.sort_brand_lower
    FROM brands WHERE id = NEW.brand_id;
  ELSE
    NEW.sort_brand_lower := NULL;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_products_sync_sort_cols ON products;
CREATE TRIGGER trg_products_sync_sort_cols
  BEFORE INSERT OR UPDATE OF name, category_id, brand_id
  ON products
  FOR EACH ROW
  EXECUTE FUNCTION products_sync_sort_cols();

CREATE OR REPLACE FUNCTION categories_cascade_sort_cols() RETURNS trigger AS $$
BEGIN
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    UPDATE products
    SET sort_category_lower = lower(NEW.name)
    WHERE category_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_categories_cascade_sort_cols ON categories;
CREATE TRIGGER trg_categories_cascade_sort_cols
  AFTER UPDATE OF name
  ON categories
  FOR EACH ROW
  EXECUTE FUNCTION categories_cascade_sort_cols();

CREATE OR REPLACE FUNCTION brands_cascade_sort_cols() RETURNS trigger AS $$
BEGIN
  IF NEW.name IS DISTINCT FROM OLD.name THEN
    UPDATE products
    SET sort_brand_lower = lower(NEW.name)
    WHERE brand_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_brands_cascade_sort_cols ON brands;
CREATE TRIGGER trg_brands_cascade_sort_cols
  AFTER UPDATE OF name
  ON brands
  FOR EACH ROW
  EXECUTE FUNCTION brands_cascade_sort_cols();

CREATE INDEX IF NOT EXISTS idx_products_default_sort
  ON products (
    sort_category_lower NULLS LAST,
    sort_brand_lower    NULLS LAST,
    sort_name_lower,
    id
  );
