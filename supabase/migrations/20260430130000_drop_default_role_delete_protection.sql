-- Phase 30.2 - Drop the default-role-delete trigger.
--
-- Original spec blocked deletion of is_default roles. UX feedback: org admins
-- should be able to delete any role they don't want, including defaults. The
-- only remaining guard is at the application layer: deletion is blocked when
-- any user (active or deactivated) currently holds the role.

drop trigger if exists trg_organization_roles_block_default_delete
  on public.organization_roles;

drop function if exists public.prevent_default_role_delete();
