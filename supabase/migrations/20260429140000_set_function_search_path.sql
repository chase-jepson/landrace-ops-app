-- Set a fixed search_path on our functions.

alter function public.set_updated_at()
  set search_path = public, pg_catalog;

alter function public.is_admin()
  set search_path = public, pg_catalog;

alter function public.products_sync_sort_cols()
  set search_path = public, pg_catalog;

alter function public.categories_cascade_sort_cols()
  set search_path = public, pg_catalog;

alter function public.brands_cascade_sort_cols()
  set search_path = public, pg_catalog;

alter function public.handle_new_user()
  set search_path = public, pg_catalog;

alter function public.emit_admin_activity_error()
  set search_path = public, pg_catalog;

alter function public.emit_admin_activity_event()
  set search_path = public, pg_catalog;

alter function public.maybe_mark_path_completion()
  set search_path = public, pg_catalog;
