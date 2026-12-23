-- 0018: anyone can create an account on the login page. Until Admin adds them to a department they have no team profile, and without one every table and function stays closed.
create table public.signup_requests (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 80), email text not null, phone text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  about text check (char_length(about) <= 300), created_at timestamptz not null default now()
);
alter table public.signup_requests enable row level security;
revoke all on public.signup_requests from anon, authenticated;
grant select on public.signup_requests to authenticated;
create policy "own request, or admin" on public.signup_requests for select to authenticated using (id = auth.uid() or app.is_admin());
insert into public.app_settings (key, value) values ('signup_open', 'true') on conflict (key) do nothing;

create function public.signup_open() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.app_settings where key = 'signup_open'), false) $$;

create function public.signup(p_name text, p_login text, p_password text, p_phone text, p_about text) returns text language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_login, ''))); uid uuid; nm text := btrim(coalesce(p_name, ''));
begin
  perform pg_advisory_xact_lock(727018);
  if not public.signup_open() then raise exception 'New accounts are closed. Please ask the Admin.' using errcode = 'P0001'; end if;
  if char_length(nm) not between 2 and 80 then raise exception 'Enter your full name.' using errcode = 'P0001', hint = 'full_name'; end if;
  if e !~ '@' then
    if e !~ '^[a-z0-9][a-z0-9._-]{1,30}$' then raise exception 'Use a simple username like tanisha (letters and numbers), or your email.' using errcode = 'P0001', hint = 'email'; end if;
    e := e || '@login.naukrisala-crm.in';
  elsif e !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(e) > 200 or e like '%@login.naukrisala-crm.in' then raise exception 'Enter a correct email.' using errcode = 'P0001', hint = 'email'; end if;
  if char_length(coalesce(p_password, '')) not between 8 and 72 or p_password !~ '[A-Za-z]' or p_password !~ '[0-9]' then raise exception 'Use at least 8 characters, with a letter and a number.' using errcode = 'P0001', hint = 'password'; end if;
  if (select count(*) from public.signup_requests where created_at > now() - interval '1 hour') >= 30 or (select count(*) from public.signup_requests) >= 200 then
    raise exception 'Too many new accounts right now. Please try again later.' using errcode = 'P0001'; end if;
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'This username or email already has an account. Log in, or choose another.' using errcode = 'P0001', hint = 'email'; end if;
  uid := app.new_login(e, p_password);
  insert into public.signup_requests (id, full_name, email, phone, about) values (uid, nm, e, app.mobile(p_phone), left(nullif(btrim(p_about), ''), 300));
  insert into public.notifications (user_id, kind, title, body, link) select id, 'lead', 'New account: ' || nm, 'Add them to a department, or decline.', '/settings/users' from public.users where role = 'admin' and is_active;
  return e;
end $$;

create function public.admin_signup_open(p_open boolean) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.require_admin(); insert into public.app_settings (key, value) values ('signup_open', to_jsonb(coalesce(p_open, false))) on conflict (key) do update set value = excluded.value; end $$;
create function public.admin_signup_approve(p_id uuid, p_department text, p_manager uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r public.signup_requests;
begin
  perform app.require_admin();
  select * into r from public.signup_requests where id = p_id for update;
  if r.id is null then raise exception 'This request is no longer waiting.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.departments where id = p_department) then raise exception 'Choose a department.' using errcode = 'P0001', hint = 'department'; end if;
  insert into public.users (id, full_name, email, phone, role, manager_id, must_change_password) values (r.id, r.full_name, r.email, r.phone, 'caller', p_manager, false);
  insert into public.user_departments (user_id, department_id) values (r.id, p_department);
  delete from public.signup_requests where id = p_id;
end $$;
create function public.admin_signup_decline(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if not exists (select 1 from public.signup_requests where id = p_id) or exists (select 1 from public.users where id = p_id) then raise exception 'This request is no longer waiting.' using errcode = 'P0001'; end if;
  delete from auth.users where id = p_id;
end $$;
revoke execute on function public.signup_open(), public.signup(text, text, text, text, text), public.admin_signup_open(boolean), public.admin_signup_approve(uuid, text, uuid), public.admin_signup_decline(uuid) from public, anon, authenticated;
grant execute on function public.signup_open(), public.signup(text, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_signup_open(boolean), public.admin_signup_approve(uuid, text, uuid), public.admin_signup_decline(uuid) to authenticated;
