-- Phase 30.2 Wave 0 - One admin role per user globally.
-- A user can be admin of at most one org. Members can still
-- belong to multiple orgs.
--
-- Pre-flight: confirm no user has 2+ admin rows. The query below should
-- return zero. Migration fails loudly if not.

do $$
declare
  dup_count int;
begin
  select count(*) into dup_count from (
    select user_id from public.organization_admins
    group by user_id having count(*) > 1
  ) t;
  if dup_count > 0 then
    raise exception 'Cannot apply unique(user_id): % users currently admin multiple orgs', dup_count;
  end if;
end $$;

alter table public.organization_admins
  drop constraint if exists organization_admins_user_id_unique;
alter table public.organization_admins
  add constraint organization_admins_user_id_unique unique (user_id);
