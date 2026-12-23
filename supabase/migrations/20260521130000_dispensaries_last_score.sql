-- Store the latest Market Scan score of a store, and when it was computed, for
-- the homepage map. Public roles can read both columns.

alter table public.dispensaries
  add column if not exists last_score smallint
    check (last_score is null or (last_score >= 0 and last_score <= 100)),
  add column if not exists last_score_date timestamptz;

comment on column public.dispensaries.last_score is
  'Latest Market Scan overall score (0-100), computed against ~10 nearest '
  'neighbors. NULL until first scored. See issue #357.';
comment on column public.dispensaries.last_score_date is
  'When last_score was last computed.';

grant select (last_score) on public.dispensaries to anon, authenticated;
grant select (last_score_date) on public.dispensaries to anon, authenticated;
