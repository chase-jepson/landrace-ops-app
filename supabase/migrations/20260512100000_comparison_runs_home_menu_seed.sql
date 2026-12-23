-- Issue #277: rescore of a completed comparison_run was scoring against an
-- empty home menu because the pre-scoring seed (raw home menu under
-- `full_report_json.products`) gets overwritten with the compact scored
-- report blob during persist. Re-running run_pipeline on the same run_id
-- then reads the missing `products` key and produces garbage output.
--
-- Fix: store the pre-scoring home menu under its own column so the scored
-- `full_report_json` can stay compact without clobbering the seed.
-- run_pipeline reads from `home_menu_seed`; legacy runs still fall back to
-- `full_report_json.products` in _home_menu_from_run for back-compat.
alter table comparison_runs
    add column if not exists home_menu_seed jsonb;

-- Backfill: every existing row whose full_report_json still carries the
-- pre-scoring shape (has a top-level `products` array) gets its menu
-- copied into home_menu_seed. Completed runs whose full_report_json was
-- already overwritten by persist_results carry no `products` key and are
-- left with home_menu_seed = null - rescoring those is still lossy, but
-- new runs from this point forward will round-trip cleanly.
update comparison_runs
set home_menu_seed = full_report_json
where home_menu_seed is null
  and full_report_json ? 'products';
