-- Re-state the full column-level GRANT SELECT block on public.dispensaries
-- to anon + authenticated, including the menu_url column added in
-- 20260506010000_dispensaries_grant_menu_url.sql.
--
-- Why this exists: the PII allowlist CI check
-- (scripts/check_dispensaries_pii_allowlist.py) parses migrations in
-- lexicographic order and treats the LATEST column-level GRANT as the
-- canonical effective allowlist (semantics intentionally chosen so a
-- single migration is the source of truth for the column set).
-- The 20260506010000 migration only granted the new menu_url
-- column, so under those parser semantics it "replaced" the original
-- 18-column allowlist with a 1-column allowlist - a false positive
-- that broke the check-dispensaries-pii GitHub Action.
--
-- The fix is to re-state the full set in a later-dated migration so
-- the parser sees one canonical allowlist again, now including the
-- menu URL column as a deliberate non-PII addition.
--
-- menu_url is non-PII: it points to the dispensary's own published
-- menu page.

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
    menu_url
) on public.dispensaries to anon, authenticated;
