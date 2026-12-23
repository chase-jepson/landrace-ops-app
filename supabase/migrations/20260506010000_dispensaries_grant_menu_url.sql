-- Let public roles read dispensaries.menu_url.

grant select (menu_url) on public.dispensaries to anon, authenticated;
