-- Run the sort-key triggers as their owner, with a fixed search_path.

ALTER FUNCTION public.products_sync_sort_cols()    SECURITY DEFINER;
ALTER FUNCTION public.categories_cascade_sort_cols() SECURITY DEFINER;
ALTER FUNCTION public.brands_cascade_sort_cols()   SECURITY DEFINER;
