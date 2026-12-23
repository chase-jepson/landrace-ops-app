-- Grant the default Supabase schema usage to the API roles.

grant usage on schema public to anon, authenticated, service_role;
