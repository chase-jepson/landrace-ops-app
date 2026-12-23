-- Phase 30.2 Wave 0 - Block DELETEs on organization_roles where is_default = true.
-- Default roles can be edited (renamed, course matrix changed) but not removed.

create or replace function public.prevent_default_role_delete()
returns trigger
language plpgsql
as $$
begin
  if old.is_default then
    raise exception 'Default org roles cannot be deleted (slug: %)', old.slug
      using errcode = 'P0001';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_organization_roles_block_default_delete
  on public.organization_roles;
create trigger trg_organization_roles_block_default_delete
  before delete on public.organization_roles
  for each row execute function public.prevent_default_role_delete();
