-- Add is_public to feature_flags. Public roles can read public flags only.

begin;

alter table public.feature_flags
  add column if not exists is_public boolean not null default false;

update public.feature_flags
  set is_public = true
  where key in (
    'market_scan_enabled',
    'curated_catalog_enabled',
    'pricing_enabled',
    'training_videos_enabled',
    'disable_new_signups',
    'payments_enabled'
  );

drop policy if exists feature_flags_read_all on public.feature_flags;
create policy feature_flags_read_all on public.feature_flags
  for select to authenticated, anon
  using (is_public);

comment on column public.feature_flags.is_public is
  'When true, anon + authenticated may read this flag via RLS (it backs a '
  'public-site behavior). When false, only the server (postgres/BYPASSRLS) and '
  'admins (feature_flags_admin policy) can read it. See issue #32.';

commit;
