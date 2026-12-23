-- Only the server may execute these functions.

revoke execute on function public.emit_admin_activity_error()
  from anon, authenticated, public;

revoke execute on function public.emit_admin_activity_event()
  from anon, authenticated, public;

revoke execute on function public.handle_new_user()
  from anon, authenticated, public;

revoke execute on function public.maybe_mark_path_completion()
  from anon, authenticated, public;
