-- NaukriSala CRM, Phase 1: users, 3-role hierarchy (Admin > Manager > Caller), row-level security, audit log.
-- Run once in Supabase: SQL Editor > New query > paste > Run.

create schema if not exists app;                     -- internal helpers, not exposed through the API
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

create type public.user_role as enum ('admin', 'manager', 'caller');

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 80),
  email text not null unique,
  phone text check (phone ~ '^\+91[6-9][0-9]{9}$'),
  role public.user_role not null,
  manager_id uuid references public.users (id) on delete restrict,
  daily_call_target int not null default 40 check (daily_call_target between 0 and 500),
  daily_connect_target int not null default 15 check (daily_connect_target between 0 and 500),
  daily_demo_target int not null default 3 check (daily_demo_target between 0 and 100),
  daily_task_target int not null default 10 check (daily_task_target between 0 and 200),
  is_active boolean not null default true,
  is_sample boolean not null default false,
  must_change_password boolean not null default true,
  theme text not null default 'light' check (theme in ('light', 'dark')),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reporting_line check ((role = 'admin') = (manager_id is null))
);
create index users_manager_idx on public.users (manager_id);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,                                     -- null = first setup or system
  actor_name text not null default 'System',
  action text not null,
  entity_type text not null,
  entity_id text not null,
  entity_name text,
  changes jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_entity_idx on public.audit_log (entity_type, entity_id, created_at desc);
create index audit_time_idx on public.audit_log (created_at desc);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

---------------------------------------------------------------- who can see whom
create function app.is_active_user() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.users where id = auth.uid() and is_active) $$;

create function app.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.users where id = auth.uid() and is_active and role = 'admin') $$;

-- Self, or anyone below me in the reporting tree. Admin sees everyone. Never sideways or upward.
create function app.can_see_user(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (
    target = auth.uid() or app.is_admin() or exists (
      with recursive chain as (
        select id from public.users where manager_id = auth.uid()
        union
        select u.id from public.users u join chain c on u.manager_id = c.id
      ) select 1 from chain where id = target))
$$;

---------------------------------------------------------------- hierarchy rules, enforced for every writer
create function app.check_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare boss public.users; team int;
begin
  perform pg_advisory_xact_lock(727001);             -- one hierarchy change at a time
  new.full_name := btrim(new.full_name);
  new.email := lower(btrim(new.email));
  new.updated_at := now();

  if new.role = 'admin' then
    new.manager_id := null;
  elsif tg_op = 'INSERT' or new.manager_id is distinct from old.manager_id
        or new.role <> old.role or (new.is_active and not old.is_active) then
    if new.manager_id is null then
      raise exception 'Choose who % reports to.', new.full_name using errcode = 'P0001';
    end if;
    select * into boss from public.users where id = new.manager_id;
    if boss.id is null or not boss.is_active then
      raise exception 'The person they report to must be an active team member.' using errcode = 'P0001';
    end if;
    if boss.id = new.id or boss.role = 'caller' or (new.role = 'manager' and boss.role <> 'admin') then
      raise exception 'A Manager reports to an Admin. A Caller reports to a Manager or an Admin.' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.role = 'admin' and old.is_active and (new.role <> 'admin' or not new.is_active)
       and not exists (select 1 from public.users where role = 'admin' and is_active and id <> old.id) then
      raise exception 'This is the only active Admin. Make someone else Admin first.' using errcode = 'P0001';
    end if;
    if (old.is_active and not new.is_active) or (new.role <> old.role and new.role <> 'admin') then
      select count(*) into team from public.users where manager_id = old.id and is_active
        and (not new.is_active or new.role = 'caller' or role = 'manager');
      if team > 0 then
        raise exception '% still has % in their team. Change who they report to first.', old.full_name,
          case when team = 1 then '1 person' else team || ' people' end using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger check_user before insert or update on public.users for each row execute function app.check_user();

create function app.block_user_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not old.is_sample then
    raise exception 'Real team members are never deleted, so their history stays. Deactivate them instead.' using errcode = 'P0001';
  end if;
  return old;
end $$;
create trigger block_user_delete before delete on public.users for each row execute function app.block_user_delete();

---------------------------------------------------------------- audit trail: automatic and permanent
create function app.actor_name() returns text
language sql stable security definer set search_path = '' as
$$ select coalesce((select full_name from public.users where id = auth.uid()), 'System') $$;

create function app.audit_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; diff jsonb; act text; r public.users;
  skip text[] := array['updated_at', 'last_seen_at', 'theme', 'created_at', 'id', 'must_change_password'];
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old) - skip; n := to_jsonb(new) - skip;
    select jsonb_object_agg(k, jsonb_build_object('from', o -> k, 'to', n -> k)) into diff
      from jsonb_object_keys(n) k where o -> k is distinct from n -> k;
    if diff is null then return null; end if;
    act := case when old.is_active and not new.is_active then 'user_deactivated'
                when new.is_active and not old.is_active then 'user_reactivated' else 'user_updated' end;
  else
    act := case tg_op when 'INSERT' then 'user_added' else 'sample_user_removed' end;
    diff := jsonb_build_object('role', jsonb_build_object('to', r.role), 'email', jsonb_build_object('to', r.email));
  end if;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (auth.uid(), app.actor_name(), act, 'user', r.id, r.full_name, diff);
  return null;
end $$;
create trigger audit_user after insert or update or delete on public.users for each row execute function app.audit_user();

create function app.audit_setting() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.value is distinct from old.value then
    insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
    values (auth.uid(), app.actor_name(), 'setting_updated', 'setting', new.key, replace(new.key, '_', ' '),
            jsonb_build_object('value', jsonb_build_object('from', old.value, 'to', new.value)));
  end if;
  return null;
end $$;
create trigger audit_setting after update on public.app_settings for each row execute function app.audit_setting();

create function app.no_change() returns trigger language plpgsql set search_path = '' as
$$ begin raise exception 'History cannot be edited or deleted.' using errcode = 'P0001'; end $$;
create trigger audit_locked before update or delete on public.audit_log for each row execute function app.no_change();
create trigger audit_no_truncate before truncate on public.audit_log for each statement execute function app.no_change();

---------------------------------------------------------------- row-level security
alter table public.users enable row level security;
alter table public.audit_log enable row level security;
alter table public.app_settings enable row level security;
revoke all on public.users, public.audit_log, public.app_settings from anon, authenticated;
grant select, insert, update, delete on public.users, public.app_settings to service_role;      -- server only
grant select on public.audit_log to service_role;

grant select on public.users to authenticated;
grant update (full_name, phone, theme) on public.users to authenticated;     -- own profile only; the rest goes through admin functions
create policy "see self and own chain" on public.users for select to authenticated using (app.can_see_user(id));
create policy "edit own profile" on public.users for update to authenticated
  using (id = auth.uid() and app.is_active_user()) with check (id = auth.uid());

grant select on public.audit_log to authenticated;
create policy "admin reads audit log" on public.audit_log for select to authenticated using (app.is_admin());

grant select on public.app_settings to authenticated;
grant update (value) on public.app_settings to authenticated;
create policy "team reads settings" on public.app_settings for select to authenticated using (app.is_active_user());
create policy "admin edits settings" on public.app_settings for update to authenticated using (app.is_admin()) with check (app.is_admin());

---------------------------------------------------------------- functions the app calls
create function app.require_admin() returns void language plpgsql stable security definer set search_path = '' as
$$ begin if not app.is_admin() then raise exception 'Only an Admin can do this.' using errcode = '42501'; end if; end $$;

create function public.admin_add_user(p_id uuid, p_full_name text, p_phone text, p_role public.user_role, p_manager_id uuid,
  p_calls int, p_connects int, p_demos int, p_tasks int, p_sample boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  insert into public.users (id, full_name, email, phone, role, manager_id, daily_call_target, daily_connect_target, daily_demo_target, daily_task_target, is_sample)
  select a.id, p_full_name, a.email, p_phone, p_role, p_manager_id, p_calls, p_connects, p_demos, p_tasks, p_sample
    from auth.users a where a.id = p_id;
  if not found then raise exception 'Login not found.' using errcode = 'P0001'; end if;
end $$;

create function public.admin_update_user(p_id uuid, p_full_name text, p_phone text, p_role public.user_role, p_manager_id uuid,
  p_calls int, p_connects int, p_demos int, p_tasks int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.users u set full_name = p_full_name, phone = p_phone, role = p_role, manager_id = p_manager_id,
    daily_call_target = p_calls, daily_connect_target = p_connects, daily_demo_target = p_demos, daily_task_target = p_tasks,
    email = (select a.email from auth.users a where a.id = p_id)
  where u.id = p_id;
  if not found then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
end $$;

create function public.admin_set_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.users set is_active = p_active where id = p_id;
  if not found then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
end $$;

create function public.admin_mark_password_reset(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  perform app.require_admin();
  update public.users set must_change_password = true where id = p_id returning full_name into n;
  if n is null then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name)
  values (auth.uid(), app.actor_name(), 'password_reset', 'user', p_id, n);
end $$;

-- Lets a Caller see who they report to (name and role only) without opening up the row.
create function public.my_manager() returns table (full_name text, role public.user_role)
language sql stable security definer set search_path = '' as $$
  select m.full_name, m.role from public.users me join public.users m on m.id = me.manager_id
  where me.id = auth.uid() and me.is_active
$$;

create function public.touch_last_seen() returns void
language sql security definer set search_path = '' as $$
  update public.users set last_seen_at = now()
  where id = auth.uid() and is_active and (last_seen_at is null or last_seen_at < now() - interval '5 minutes')
$$;

-- First Admin. Server only, and only while no Admin exists.
create function public.create_first_admin(p_id uuid, p_full_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727001);
  if exists (select 1 from public.users where role = 'admin') then
    raise exception 'Setup is already done.' using errcode = 'P0001';
  end if;
  insert into public.users (id, full_name, email, role, must_change_password)
  select id, p_full_name, email, 'admin', false from auth.users where id = p_id;
end $$;

revoke execute on function public.admin_add_user, public.admin_update_user, public.admin_set_active,
  public.admin_mark_password_reset, public.my_manager, public.touch_last_seen, public.create_first_admin from public, anon, authenticated;
revoke execute on all functions in schema app from public;
grant execute on function app.is_active_user(), app.is_admin(), app.can_see_user(uuid) to authenticated;
grant execute on function public.admin_add_user, public.admin_update_user, public.admin_set_active,
  public.admin_mark_password_reset, public.my_manager, public.touch_last_seen to authenticated;
grant execute on function public.create_first_admin to service_role;

-- Default working hours, IST. Days: 1 = Monday ... 7 = Sunday. Admin can change these in Settings.
insert into public.app_settings (key, value) values ('working_hours', '{"start":"10:00","end":"19:00","days":[1,2,3,4,5,6]}');
