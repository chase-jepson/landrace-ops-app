-- Foreign key from dispensaries.owner_brand_id to brands. Deleting a brand
-- clears the pointer. The migration stops if a pointer has no brand.

DO $$
DECLARE
  orphan_count integer;
BEGIN
  SELECT count(*) INTO orphan_count
  FROM public.dispensaries d
  WHERE d.owner_brand_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.brands b WHERE b.id = d.owner_brand_id
    );

  IF orphan_count > 0 THEN
    RAISE EXCEPTION
      'dispensaries.owner_brand_id has % dangling pointer(s) (no matching brands.id). Manual cleanup required before applying this migration. Options: (a) UPDATE dispensaries SET owner_brand_id = NULL WHERE owner_brand_id NOT IN (SELECT id FROM brands); (b) reassign each row to the right parent brand.',
      orphan_count;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'dispensaries_owner_brand_id_fkey'
      AND conrelid = 'public.dispensaries'::regclass
  ) THEN
    ALTER TABLE public.dispensaries
      ADD CONSTRAINT dispensaries_owner_brand_id_fkey
      FOREIGN KEY (owner_brand_id)
      REFERENCES public.brands(id)
      ON DELETE SET NULL;
  END IF;
END $$;
