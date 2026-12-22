-- NaukriSala CRM: Admin manages logins through protected database functions, so the app needs no server key.
-- Every function checks the caller is an active Admin (or, for first setup, the private setup code).

create extension if not exists pgcrypto with schema extensions;

create table app.secrets (key text primary key, hash text not null);
revoke all on app.secrets from public;

drop function public.admin_add_user(uuid, text, text, public.user_role, uuid, int, int, int, int, boolean);
drop function public.admin_update_user(uuid, text, text, public.user_role, uuid, int, int, int, int);
drop function public.admin_set_active(uuid, boolean);
drop function public.admin_mark_password_reset(uuid);
drop function public.create_first_admin(uuid, text);

-- Creates an email + password login. Internal only.
create function app.new_login(p_email text, p_password text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := gen_random_uuid(); e text := lower(btrim(p_email));
begin
  if exists (select 1 from auth.users where lower(email) = e) then
    raise exception 'This email already has a login.' using errcode = 'P0001', hint = 'email';
  end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token, phone_change, phone_change_token)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', e,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text, 'email', jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true), now(), now(), now());
  return uid;
end $$;

create function app.set_password(p_id uuid, p_password text) returns void
language sql security definer set search_path = '' as $$
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_id
$$;

create function public.admin_add_user(p_email text, p_password text, p_full_name text, p_phone text, p_role public.user_role,
  p_manager_id uuid, p_calls int, p_connects int, p_demos int, p_tasks int, p_sample boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  perform app.require_admin();
  uid := app.new_login(p_email, p_password);
  insert into public.users (id, full_name, email, phone, role, manager_id, daily_call_target, daily_connect_target, daily_demo_target, daily_task_target, is_sample)
  values (uid, p_full_name, p_email, p_phone, p_role, p_manager_id, p_calls, p_connects, p_demos, p_tasks, p_sample);
  return uid;
end $$;

create function public.admin_update_user(p_id uuid, p_email text, p_full_name text, p_phone text, p_role public.user_role, p_manager_id uuid,
  p_calls int, p_connects int, p_demos int, p_tasks int) returns void
language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(p_email));
begin
  perform app.require_admin();
  if exists (select 1 from auth.users where lower(email) = e and id <> p_id) then
    raise exception 'This email already has a login.' using errcode = 'P0001', hint = 'email';
  end if;
  update public.users set full_name = p_full_name, email = e, phone = p_phone, role = p_role, manager_id = p_manager_id,
    daily_call_target = p_calls, daily_connect_target = p_connects, daily_demo_target = p_demos, daily_task_target = p_tasks
  where id = p_id;
  if not found then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  update auth.users set email = e, updated_at = now() where id = p_id and email is distinct from e;
  update auth.identities set identity_data = identity_data || jsonb_build_object('email', e) where user_id = p_id and provider = 'email';
end $$;

create function public.admin_set_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.users set is_active = p_active where id = p_id;
  if not found then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  update auth.users set banned_until = case when p_active then null else now() + interval '100 years' end where id = p_id;
  if not p_active then delete from auth.sessions where user_id = p_id; end if;
end $$;

create function public.admin_reset_password(p_id uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  perform app.require_admin();
  if p_id = auth.uid() then raise exception 'Use Change password for your own login.' using errcode = 'P0001'; end if;
  update public.users set must_change_password = true where id = p_id and is_active returning full_name into n;
  if n is null then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  perform app.set_password(p_id, p_password);
  delete from auth.sessions where user_id = p_id;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name)
  values (auth.uid(), app.actor_name(), 'password_reset', 'user', p_id, n);
end $$;

create function public.admin_remove_samples() returns int
language plpgsql security definer set search_path = '' as $$
declare ids uuid[];
begin
  perform app.require_admin();
  if exists (select 1 from public.users r join public.users s on s.id = r.manager_id where s.is_sample and not r.is_sample) then
    raise exception 'A real team member reports to a sample user. Change who they report to first.' using errcode = 'P0001';
  end if;
  select array_agg(id) into ids from public.users where is_sample;
  if ids is null then return 0; end if;
  delete from public.users where id = any(ids) and role = 'caller';
  delete from public.users where id = any(ids);
  delete from auth.users where id = any(ids);
  return cardinality(ids);
end $$;

-- Own password: used for the first-login change, and after checking the current password in the app.
create function public.change_my_password(p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  perform app.set_password(auth.uid(), p_password);
  update public.users set must_change_password = false where id = auth.uid();
end $$;

-- First setup: only while no Admin exists, and only with the private setup code.
create function public.setup_needed() returns boolean
language sql stable security definer set search_path = '' as
$$ select not exists (select 1 from public.users where role = 'admin') $$;

create function public.claim_first_admin(p_code text, p_full_name text, p_email text, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid; h text;
begin
  perform pg_advisory_xact_lock(727001);
  if exists (select 1 from public.users where role = 'admin') then
    raise exception 'Setup is already done.' using errcode = 'P0001';
  end if;
  select hash into h from app.secrets where key = 'setup_code';
  if h is null or extensions.crypt(coalesce(p_code, ''), h) <> h then
    raise exception 'That setup code is not right.' using errcode = 'P0001', hint = 'code';
  end if;
  uid := app.new_login(p_email, p_password);
  insert into public.users (id, full_name, email, role, must_change_password) values (uid, p_full_name, lower(btrim(p_email)), 'admin', false);
  delete from app.secrets where key = 'setup_code';
end $$;

revoke execute on function app.new_login, app.set_password from public;
revoke execute on function public.admin_add_user, public.admin_update_user, public.admin_set_active, public.admin_reset_password,
  public.admin_remove_samples, public.change_my_password, public.setup_needed, public.claim_first_admin from public, anon, authenticated;
grant execute on function public.admin_add_user, public.admin_update_user, public.admin_set_active, public.admin_reset_password,
  public.admin_remove_samples, public.change_my_password to authenticated;
grant execute on function public.setup_needed, public.claim_first_admin to anon, authenticated;
