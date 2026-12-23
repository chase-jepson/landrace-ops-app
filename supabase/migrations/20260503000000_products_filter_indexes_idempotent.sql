-- Create the product filter indexes if they do not exist yet.

CREATE INDEX IF NOT EXISTS idx_products_brand_id
  ON products (brand_id)
  WHERE brand_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_category_id
  ON products (category_id)
  WHERE category_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_subcategory_id
  ON products (subcategory_id)
  WHERE subcategory_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_classification_id
  ON products (classification_id)
  WHERE classification_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_strain_id
  ON products (strain_id)
  WHERE strain_id IS NOT NULL;
