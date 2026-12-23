-- Base catalog tables: brands, strains, products, dispensaries, and their
-- lookup tables.
--
-- The original database got these tables from a one-time import, so no
-- migration created them. This file declares the columns that the API, the
-- web app, and the later migrations use, so that a new database can start
-- from nothing. It holds no rows.

create extension if not exists cube;
create extension if not exists earthdistance;

create table if not exists public.categories (
  id text primary key,
  name text not null,
  default_uom text
);

create table if not exists public.subcategories (
  id text primary key,
  name text not null,
  category_id text references public.categories(id)
);

create table if not exists public.classifications (id text primary key, name text not null);
create table if not exists public.terpenes (id text primary key, name text not null);
create table if not exists public.cannabinoids (id text primary key, name text not null);
create table if not exists public.concentrate_types (id text primary key, name text not null);
create table if not exists public.attribute_categories (id text primary key, name text not null);
create table if not exists public.breeders (id text primary key, name text not null);

create table if not exists public.attributes (
  id text primary key,
  name text not null,
  attribute_category_id text references public.attribute_categories(id)
);

create table if not exists public.states (
  abbreviation text primary key,
  name text not null,
  legal_status text,
  tracking_system text,
  regulatory_agency text
);

create table if not exists public.brands (
  id text primary key,
  name text not null,
  description text,
  website text,
  is_mso boolean default false,
  parent_brand_id text references public.brands(id),
  logo_url text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.strains (
  id text primary key,
  name text not null,
  description text,
  classification_id text references public.classifications(id),
  breeder_id text references public.breeders(id)
);

create table if not exists public.products (
  id text primary key,
  name text not null,
  description text,
  image_url text,
  amount double precision,
  uom text,
  brand_id text references public.brands(id),
  strain_id text references public.strains(id),
  category_id text references public.categories(id),
  subcategory_id text references public.subcategories(id),
  classification_id text references public.classifications(id),
  search_tsv tsvector generated always as (
    to_tsvector('english', coalesce(name, '') || ' ' || coalesce(description, ''))
  ) stored,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists idx_products_search_tsv on public.products using gin (search_tsv);

create table if not exists public.product_attribute_joins (
  product_id text references public.products(id) on delete cascade,
  attribute_id text references public.attributes(id),
  source text,
  primary key (product_id, attribute_id)
);

create table if not exists public.product_cannabinoid_joins (
  product_id text references public.products(id) on delete cascade,
  cannabinoid_id text references public.cannabinoids(id),
  primary key (product_id, cannabinoid_id)
);

create table if not exists public.product_concentrate_type_joins (
  product_id text references public.products(id) on delete cascade,
  concentrate_type_id text references public.concentrate_types(id),
  primary key (product_id, concentrate_type_id)
);

create table if not exists public.strain_terpene_joins (
  strain_id text references public.strains(id) on delete cascade,
  terpene_id text references public.terpenes(id),
  percentage double precision,
  primary key (strain_id, terpene_id)
);

create table if not exists public.strain_attribute_joins (
  strain_id text references public.strains(id) on delete cascade,
  attribute_id text references public.attributes(id),
  primary key (strain_id, attribute_id)
);

create table if not exists public.dispensaries (
  id text primary key,
  name text not null,
  type text,
  license_type text,
  address text,
  city text,
  state text,
  zip_code text,
  country text,
  latitude double precision,
  longitude double precision,
  phone text,
  email text,
  website text,
  services text,
  payment_methods text,
  owner_brand_id text,
  search_tsv tsvector generated always as (
    to_tsvector('english', coalesce(name, '') || ' ' || coalesce(city, ''))
  ) stored,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.dispensary_hours (
  dispensary_id text references public.dispensaries(id) on delete cascade,
  day_of_week text not null,
  opens_at text,
  closes_at text,
  is_closed boolean default false,
  primary key (dispensary_id, day_of_week)
);

-- Only the API reads the catalog, as the table owner. Browser roles get no
-- policy, so they get no rows.
do $$
declare
  t text;
begin
  foreach t in array array[
    'attribute_categories', 'attributes', 'brands', 'breeders', 'cannabinoids',
    'categories', 'classifications', 'concentrate_types', 'dispensary_hours',
    'product_attribute_joins', 'product_cannabinoid_joins',
    'product_concentrate_type_joins', 'products', 'states',
    'strain_attribute_joins', 'strain_terpene_joins', 'strains',
    'subcategories', 'terpenes'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
