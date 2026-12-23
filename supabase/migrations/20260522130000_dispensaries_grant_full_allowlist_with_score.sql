-- Re-state the full column-level GRANT SELECT block on public.dispensaries
-- to anon + authenticated, including last_score + last_score_date added in
-- 20260521130000_dispensaries_last_score.sql (#357).
--
-- Why this exists: same reason as 20260506160000. The PII allowlist CI check
-- (scripts/check_dispensaries_pii_allowlist.py) parses migrations in
-- lexicographic order and treats the LATEST column-level GRANT as the
-- canonical effective allowlist. The 20260521130000 migration only granted
-- the two new score columns, so under those parser semantics it "replaced"
-- the full allowlist with a 2-column one - a false positive that broke the
-- check-dispensaries-pii GitHub Action.
--
-- Fix: re-state the full set in a later-dated migration so the parser sees one
-- canonical allowlist again, now including the two score columns as a
-- deliberate non-PII addition.
--
-- last_score (smallint 0-100) + last_score_date (timestamptz) are non-PII: an
-- aggregate Market Scan score for the store and when it was computed. No
-- personal data. They power the homepage map (#356).

revoke select on public.dispensaries from anon, authenticated;

grant select (
    id,
    name,
    type,
    license_type,
    address,
    city,
    state,
    zip_code,
    country,
    latitude,
    longitude,
    phone,
    website,
    services,
    created_at,
    updated_at,
    search_tsv,
    owner_brand_id,
    menu_url,
    last_score,
    last_score_date
) on public.dispensaries to anon, authenticated;
