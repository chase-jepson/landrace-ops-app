-- Dedupe dispensaries + strip tracking params from website URLs.
--
-- Dedupe rules:
--   Group by (lower(trim(name)), lower(trim(address))).
--   Keeper precedence:
--     1. type = 'dispensary' beats any other type (delivery / null / store).
--     2. Among ties, the row with the most populated optional fields wins.
--     3. Final tiebreaker: ascending id.
--   Non-keepers in each group are deleted.
--
-- URL cleanup rules:
--   Strip known tracking params (case-insensitive key match):
--     utm_source utm_medium utm_campaign utm_term utm_content utm_id utm_name
--     y_source igshid fbclid gclid gbraid wbraid msclkid mc_cid mc_eid ref gmb
--   Preserve menu/location params: locationId, store, loc, l, meadowPath,
--   meadowQuery, shop, wp_store_id, store_updated, store_id, y (etc — anything
--   not on the blocklist).
--   If stripping empties the query string, drop the trailing '?'.

begin;

-- === 1. Dedupe =============================================================
with normalized as (
  select
    id,
    type,
    email, phone, website, license_type, zip_code, latitude, longitude, services, payment_methods,
    lower(trim(name)) as name_key,
    lower(trim(address)) as addr_key
  from dispensaries
  where name is not null and trim(name) <> ''
    and address is not null and trim(address) <> ''
),
ranked as (
  select
    id,
    row_number() over (
      partition by name_key, addr_key
      order by
        case when type = 'dispensary' then 0 else 1 end,
        (
          (email is not null and email <> '')::int +
          (phone is not null and phone <> '')::int +
          (website is not null and website <> '')::int +
          (license_type is not null and license_type <> '')::int +
          (zip_code is not null and zip_code <> '')::int +
          (latitude is not null)::int +
          (longitude is not null)::int +
          (services is not null and services <> '')::int +
          (payment_methods is not null and payment_methods <> '')::int
        ) desc,
        id
    ) as rn
  from normalized
)
delete from dispensaries
where id in (select id from ranked where rn > 1);

-- === 2. Website URL cleanup ===============================================
-- Implemented inline with regexp_split_to_table so it stays pure SQL and
-- doesn't require a helper function. Tracking blocklist is case-insensitive.

with stripped as (
  select
    d.id,
    d.website as original,
    case
      when d.website !~ '\?' then d.website
      else
        substring(d.website from '^[^?]+')
        ||
        case
          when rebuilt.qs is null or rebuilt.qs = '' then ''
          else '?' || rebuilt.qs
        end
    end as cleaned
  from dispensaries d
  left join lateral (
    select string_agg(kv, '&') as qs
    from regexp_split_to_table(substring(d.website from '\?(.*)$'), '&') as kv
    where kv <> ''
      and lower(split_part(kv, '=', 1)) not in (
        'utm_source','utm_medium','utm_campaign','utm_term','utm_content','utm_id','utm_name',
        'y_source','igshid','fbclid','gclid','gbraid','wbraid','msclkid',
        'mc_cid','mc_eid','ref','gmb'
      )
  ) rebuilt on true
  where d.website is not null and d.website <> ''
)
update dispensaries d
set website = s.cleaned
from stripped s
where d.id = s.id
  and s.original is distinct from s.cleaned;

commit;
