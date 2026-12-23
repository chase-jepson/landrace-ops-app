-- A verified domain belongs to one organization. The migration stops if a
-- verified domain is already shared.

do $$
declare
  duplicate_count integer;
begin
  select count(*)
    into duplicate_count
  from (
    select lower(domain) as d
      from public.organization_domains
     where verified_at is not null
     group by lower(domain)
    having count(*) > 1
  ) dups;

  if duplicate_count > 0 then
    raise exception
      'Phase 3.1 H-6 migration aborted: % verified domain(s) are claimed by '
      'more than one org. Resolve duplicates in organization_domains first.',
      duplicate_count;
  end if;
end $$;

create unique index if not exists organization_domains_unique_verified
  on public.organization_domains (lower(domain))
  where verified_at is not null;

comment on index public.organization_domains_unique_verified is
  'prevents two orgs from both verifying the same domain. '
  'auth/callback auto-joins by verified domain; without this constraint a '
  'second org could silently inherit users from a domain it does not own.';
