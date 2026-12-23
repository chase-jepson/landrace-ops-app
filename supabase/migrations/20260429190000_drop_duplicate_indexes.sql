-- Performance hardening 2026-04-29: drop the 5 duplicate-index pairs
-- the linter flagged. Each pair is byte-identical (same table, same
-- columns, same kind), so dropping one is a pure win - same query
-- plans, less disk, less write amplification.
--
-- Selection rule:
--   - When one of the pair is the auto-generated UNIQUE constraint
--     index (`_key` suffix), keep that one - dropping it would also
--     drop the constraint
--   - Otherwise keep the more descriptive `_id` name and drop the
--     bare-column alias

-- comparison_run_competitors: drop the manual duplicate of the
-- unique-constraint index
drop index if exists public.idx_comp_run_comp_unique;

-- products: drop the four short-name duplicates of the *_id indexes
drop index if exists public.idx_products_brand;
drop index if exists public.idx_products_category;
drop index if exists public.idx_products_classification;
drop index if exists public.idx_products_subcategory;
