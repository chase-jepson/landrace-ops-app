-- Issue #327: trade_area_type column on dispensaries.
--
-- Captures the structural shape of the store's neighborhood so the
-- closest-competitor cohort and leaderboard framing can render the
-- right comparison logic. Urban / suburban-arterial / corridor / tourism
-- stores have meaningfully different baskets, hours, and shopper mix -
-- the report should not hand the same playbook to all four.
--
-- This migration is the schema-add half. Backfill is editorial /
-- heuristic (lat/long against population density, corridor proximity,
-- manual override for known tourism markets) and ships as a follow-on
-- - the schema unblocks bulk SQL updates when the editorial cut is
-- ready. Rows stay NULL until then; the FE hides the badge on NULL.
--
-- Allowed values - check constraint enforces them so a typo can't
-- corrupt the column. NULL means 'unknown / not classified yet'.

begin;

alter table public.dispensaries
  add column if not exists trade_area_type text
    check (trade_area_type in (
      'urban',
      'suburban_arterial',
      'corridor',
      'tourism'
    ));

comment on column public.dispensaries.trade_area_type is
  'Issue #327: editorial classification of the store''s neighborhood '
  'shape. urban = walk-in dense city; suburban_arterial = drive-up '
  'roadside; corridor = highway pass-through; tourism = anchored to '
  'a tourism market. NULL = not classified.';

commit;
