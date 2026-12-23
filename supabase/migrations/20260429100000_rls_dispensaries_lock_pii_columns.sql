-- Public roles can read only the listed columns of dispensaries. Contact
-- and payment columns are not in the list.

alter table public.dispensaries enable row level security;

revoke select on public.dispensaries from anon, authenticated;

grant select (
  id, name, type, license_type, address, city, state, zip_code,
  country, latitude, longitude, phone, website, services, created_at,
  updated_at, search_tsv, owner_brand_id
) on public.dispensaries to anon, authenticated;

create policy dispensaries_public_read
  on public.dispensaries
  for select
  to anon, authenticated
  using (true);
