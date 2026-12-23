-- Let service_role read and write user_profiles.

grant select, insert, update, delete on public.user_profiles to service_role;
