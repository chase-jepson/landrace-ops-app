-- Use 'both' as the one label for stores that serve medical and adult-use
-- customers, and refresh the planner statistics for products.

update public.dispensaries
  set license_type = 'both'
  where license_type = 'hybrid';

analyze public.products;
