-- Admin may set a person's password directly. Then they are not forced to change it at first login.
create function public.admin_set_must_change(p_id uuid, p_must boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.users set must_change_password = p_must where id = p_id;
end $$;
revoke execute on function public.admin_set_must_change from public, anon;
grant execute on function public.admin_set_must_change to authenticated;
