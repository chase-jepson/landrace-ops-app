# Pattern: Denormalized Sort Keys (Option D)

**Result:** Catalog cold load 6.7s → 0.9s  
**Reference implementation:** `supabase/migrations/20260422180000_*.sql` + `20260422180001_*.sql`

## Problem

Large tables (products, dispensaries, brands) need fast `ORDER BY` on columns that come from joins (e.g., sort by brand name when brand name lives in the `brands` table, not `products`). A naive `ORDER BY b.name` requires a sort over a joined result set — expensive on a large table, no index can cover it cleanly.

## Solution

Denormalize the sort key(s) onto the queried table as lowercased text columns, maintain them with triggers, and build a composite btree index over them.

## 6-step template

1. **Add `sort_*_lower text` columns** to the table being sorted.
   ```sql
   alter table products add column sort_brand_lower text;
   alter table products add column sort_name_lower text;
   ```

2. **Backfill** existing rows.
   ```sql
   update products p
   set sort_brand_lower = lower(b.name),
       sort_name_lower  = lower(p.name)
   from brands b
   where p.brand_id = b.id;
   ```

3. **BEFORE INSERT OR UPDATE trigger** on the queried table to maintain sort cols when the row's own columns change.
   ```sql
   create or replace function update_sort_name_lower()
   returns trigger language plpgsql as $$
   begin
     new.sort_name_lower := lower(new.name);
     return new;
   end;
   $$;
   create trigger trg_products_sort_name
     before insert or update on products
     for each row execute function update_sort_name_lower();
   ```

4. **AFTER UPDATE triggers on parent tables** to cascade renames.
   ```sql
   create or replace function cascade_brand_rename_to_products()
   returns trigger language plpgsql as $$
   begin
     update products
     set sort_brand_lower = lower(new.name)
     where brand_id = new.id;
     return new;
   end;
   $$;
   create trigger trg_brands_cascade_rename
     after update of name on brands
     for each row execute function cascade_brand_rename_to_products();
   ```

5. **`CREATE INDEX CONCURRENTLY`** on the composite sort columns plus `id` as tiebreaker.
   ```sql
   create index concurrently products_sort_idx
     on products (sort_brand_lower nulls last, sort_name_lower nulls last, id);
   ```
   Note: `CREATE INDEX CONCURRENTLY` cannot run inside a transaction. Run it via the Supabase dashboard SQL editor, NOT `npx supabase db push` (which wraps everything in a transaction).

6. **Rewrite ORDER BY** in queries to reference the denormalized columns.
   ```sql
   -- Before (slow, no index coverage):
   order by b.name, p.name, p.id

   -- After (fast, composite btree):
   order by p.sort_brand_lower nulls last, p.sort_name_lower nulls last, p.id
   ```

## When to apply this pattern

Apply when all three are true:
- Table has 100K+ rows
- Default sort spans a join (sort key lives on a related table)
- Sort column is updated infrequently relative to read frequency

Do NOT apply speculatively. Triggers add write overhead — add sort columns only for proven hot paths.

## Working example

The `products` table carries `sort_brand_lower`, `sort_name_lower`, and `sort_category_lower`. Cascade triggers exist on `brands` and `categories`. The composite btree is `idx_products_default_sort`.

See migrations:
- `supabase/migrations/20260422180000_products_sort_columns.sql`
- `supabase/migrations/20260422180001_products_sort_index.sql`
