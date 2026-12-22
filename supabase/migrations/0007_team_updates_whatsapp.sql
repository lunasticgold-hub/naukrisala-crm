-- NaukriSala CRM: team visibility per role, permanent removal, daily updates, WhatsApp notification outbox, reports.

---------------------------------------------------------------- people: WhatsApp number, removal
alter table public.users
  add column whatsapp_number text check (whatsapp_number ~ '^\+91[6-9][0-9]{9}$'),
  add column whatsapp_opt_in boolean not null default true,
  add column removed_at timestamptz;

create function public.admin_set_whatsapp(p_id uuid, p_number text, p_opt_in boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare m text := app.mobile(p_number); n text;
begin
  perform app.require_admin();
  if nullif(btrim(p_number), '') is not null and m is null then raise exception 'Enter a 10-digit Indian mobile number.' using errcode = 'P0001', hint = 'whatsapp'; end if;
  update public.users set whatsapp_number = m, whatsapp_opt_in = coalesce(p_opt_in, true) where id = p_id and removed_at is null returning full_name into n;
  if n is null then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (auth.uid(), app.actor_name(), 'whatsapp_number_set', 'user', p_id::text, n, jsonb_build_object('set', m is not null, 'opt_in', p_opt_in));
end $$;

-- What would be left without an owner if this person is removed.
create function public.admin_removal_check(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return jsonb_build_object(
    'open_leads', (select count(*) from public.leads where owner_id = p_id and stage not in ('enrolled','lost','not_interested','wrong_number')),
    'live_tasks', (select count(*) from public.tasks where assignee_id = p_id and status in ('todo','in_progress','blocked','submitted') and approval_status in ('not_required','approved','pending')),
    'pending_assigned', (select count(*) from public.tasks where assigner_id = p_id and approval_status in ('pending','sent_back')),
    'meetings', (select count(*) from public.meeting_attendees a join public.meetings m on m.id = a.meeting_id where a.user_id = p_id and m.starts_at > now()),
    'reports', (select count(*) from public.users where manager_id = p_id and is_active),
    'is_self', p_id = auth.uid(),
    'last_admin', (select role = 'admin' from public.users where id = p_id) and not exists (select 1 from public.users where role = 'admin' and is_active and id <> p_id));
end $$;

-- Remove permanently: open work moves to the new owner first, login is destroyed, history stays as "Name (removed)".
create function public.admin_remove_user(p_id uuid, p_new_owner uuid, p_confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.users; o public.users; nl int; nt int; nr int; np int;
begin
  perform app.require_admin();
  select * into u from public.users where id = p_id;
  if u.id is null or u.removed_at is not null then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  if p_id = auth.uid() then raise exception 'You cannot remove yourself.' using errcode = 'P0001'; end if;
  if u.role = 'admin' and not exists (select 1 from public.users where role = 'admin' and is_active and removed_at is null and id <> p_id) then raise exception 'This is the last Admin and cannot be removed.' using errcode = 'P0001'; end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> lower(u.full_name) then raise exception 'Type the name exactly as shown to confirm.' using errcode = 'P0001', hint = 'confirm'; end if;
  select * into o from public.users where id = coalesce(p_new_owner, auth.uid()) and is_active and removed_at is null;
  if o.id is null or o.id = p_id then raise exception 'Choose an active person to take over their work.' using errcode = 'P0001', hint = 'owner'; end if;

  update public.leads set owner_id = o.id, updated_at = now() where owner_id = p_id and stage not in ('enrolled','lost','not_interested','wrong_number');
  get diagnostics nl = row_count;
  insert into public.activities (lead_id, actor_id, actor_name, kind, summary, meta)
  select id, auth.uid(), app.actor_name(), 'assigned', 'Assigned to ' || o.full_name || ' (was ' || u.full_name || ', removed)', jsonb_build_object('to', o.id, 'from', p_id)
  from public.leads where owner_id = o.id and updated_at > now() - interval '5 seconds';
  update public.tasks set assignee_id = o.id, updated_at = now() where assignee_id = p_id and status in ('todo','in_progress','blocked','submitted');
  get diagnostics nt = row_count;
  update public.tasks set approval_status = 'rejected', status = 'cancelled', admin_comment = 'Withdrawn: ' || u.full_name || ' was removed' where assigner_id = p_id and approval_status in ('pending','sent_back');
  get diagnostics np = row_count;
  update public.users set manager_id = case when o.role = 'caller' then (select id from public.users where role = 'admin' and is_active order by created_at limit 1) else o.id end
  where manager_id = p_id and is_active and role = 'caller';
  get diagnostics nr = row_count;
  update public.users set manager_id = (select id from public.users where role = 'admin' and is_active order by created_at limit 1) where manager_id = p_id and role = 'manager';
  delete from public.meeting_attendees a using public.meetings m where m.id = a.meeting_id and a.user_id = p_id and m.starts_at > now();

  update public.users set is_active = false, removed_at = now(), full_name = left(u.full_name, 70) || ' (removed)', phone = null, whatsapp_number = null, whatsapp_opt_in = false where id = p_id;
  update auth.users set banned_until = now() + interval '100 years', encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf')),
    email = 'removed-' || p_id || '@removed.naukrisala-crm.in', raw_user_meta_data = '{}' where id = p_id;
  update public.users set email = 'removed-' || p_id || '@removed.naukrisala-crm.in' where id = p_id;
  delete from auth.identities where user_id = p_id;
  delete from auth.sessions where user_id = p_id;
  delete from public.notifications where user_id = p_id;
  delete from public.whatsapp_messages where recipient_user_id = p_id and status in ('queued','retry');
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (auth.uid(), app.actor_name(), 'user_removed', 'user', p_id::text, u.full_name, jsonb_build_object('work_moved_to', o.full_name, 'leads', nl, 'tasks', nt, 'reports_moved', nr, 'pending_withdrawn', np));
  return jsonb_build_object('leads', nl, 'tasks', nt, 'reports', nr, 'to', o.full_name);
end $$;

-- Pickers never offer removed people.
create or replace function public.team_directory() returns table (id uuid, full_name text, role public.user_role)
language sql stable security definer set search_path = '' as $$
  select u.id, u.full_name, u.role from public.users u where app.is_active_user() and u.is_active and u.removed_at is null and (not u.is_sample or app.is_admin() or u.id = auth.uid())
  order by case u.role when 'admin' then 0 when 'manager' then 1 else 2 end, u.full_name
$$;

---------------------------------------------------------------- daily updates
create table public.daily_updates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users on delete cascade,
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  done text not null check (char_length(btrim(done)) between 2 and 4000), left_over text, blocked text, tomorrow text,
  auto_stats jsonb not null default '{}', submitted_at timestamptz not null default now(), edited_at timestamptz,
  unique (user_id, day)
);
create index daily_updates_day_idx on public.daily_updates (day desc);
alter table public.daily_updates enable row level security;
revoke all on public.daily_updates from anon, authenticated;
grant select on public.daily_updates to authenticated;
create policy "own and chain updates" on public.daily_updates for select to authenticated using (app.can_see_user(user_id));
insert into public.app_settings (key, value) values ('daily_update', '{"due":"20:30","missing_after":"21:00","notify_edits":false}') on conflict (key) do nothing;

create function app.today_ist() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function app.day_stats(p_user uuid, p_day date) returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (select (p_day::timestamp at time zone 'Asia/Kolkata') s, ((p_day + 1)::timestamp at time zone 'Asia/Kolkata') e)
  select jsonb_build_object(
    'calls', (select count(*) from public.calls c, b where c.caller_id = p_user and c.created_at >= b.s and c.created_at < b.e),
    'connected', (select count(*) from public.calls c, b where c.caller_id = p_user and c.created_at >= b.s and c.created_at < b.e and c.outcome not in ('no_answer','busy','switched_off','wrong_number')),
    'demos', (select count(*) from public.calls c, b where c.caller_id = p_user and c.created_at >= b.s and c.created_at < b.e and c.outcome = 'demo_booked'),
    'tasks_done', (select count(*) from public.tasks t, b where t.assignee_id = p_user and t.status = 'completed' and t.completed_at >= b.s and t.completed_at < b.e),
    'overdue', (select count(*) from public.tasks t where t.assignee_id = p_user and t.approval_status in ('not_required','approved') and t.status in ('todo','in_progress','blocked') and t.due_at < now()))
$$;
create function public.my_day_stats() returns jsonb language sql stable security definer set search_path = '' as $$ select app.day_stats(auth.uid(), app.today_ist()) $$;

create function public.daily_update_submit(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare prev public.daily_updates; st jsonb := app.day_stats(auth.uid(), app.today_ist()); me public.users; first boolean; a record; msg text;
begin
  select * into me from public.users where id = auth.uid() and is_active;
  if me.id is null then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'done'), '') is null then raise exception 'Write what you did today.' using errcode = 'P0001', hint = 'done'; end if;
  select * into prev from public.daily_updates where user_id = me.id and day = app.today_ist();
  first := prev.id is null;
  insert into public.daily_updates (user_id, done, left_over, blocked, tomorrow, auto_stats)
  values (me.id, btrim(p->>'done'), nullif(btrim(p->>'left_over'), ''), nullif(btrim(p->>'blocked'), ''), nullif(btrim(p->>'tomorrow'), ''), st)
  on conflict (user_id, day) do update set done = excluded.done, left_over = excluded.left_over, blocked = excluded.blocked, tomorrow = excluded.tomorrow, auto_stats = excluded.auto_stats, edited_at = now();
  if first or coalesce(((select value from public.app_settings where key = 'daily_update')->>'notify_edits')::boolean, false) then
    msg := 'Calls ' || (st->>'calls') || ' · Connected ' || (st->>'connected') || ' · Tasks done ' || (st->>'tasks_done') || E'\nDone: ' || left(btrim(p->>'done'), 300)
      || E'\nBlocked: ' || coalesce(left(nullif(btrim(p->>'blocked'), ''), 200), 'None');
    for a in select id from public.users where role = 'admin' and is_active and id <> me.id loop
      perform app.notify(a.id, case when first then 'daily_update' else 'daily_update_edit' end,
        '📋 Daily update' || case when first then '' else ' (edited)' end || ' — ' || me.full_name || ' (' || initcap(me.role::text) || ')', msg, '/updates?person=' || me.id);
    end loop;
    if me.manager_id is not null and (select role from public.users where id = me.manager_id) = 'manager' then
      perform app.notify(me.manager_id, 'daily_update_team', 'Daily update — ' || me.full_name, msg, '/updates?person=' || me.id, false);
    end if;
  end if;
  return jsonb_build_object('first', first, 'stats', st);
end $$;

-- Evening reminder to each person without an update, then a missing list for Admin. Runs every 15 minutes, acts once per day.
create function app.daily_tick() returns void language plpgsql security definer set search_path = '' as $$
declare s jsonb := (select value from public.app_settings where key = 'daily_update'); t time := (now() at time zone 'Asia/Kolkata')::time; d date := app.today_ist();
  u record; names text; done jsonb := coalesce((select value from public.app_settings where key = 'daily_update_sent'), '{}');
begin
  if t >= (s->>'due')::time and coalesce(done->>'reminder', '') <> d::text then
    for u in select id from public.users x where is_active and removed_at is null and not is_sample and role <> 'admin'
      and not exists (select 1 from public.daily_updates where user_id = x.id and day = d) loop
      insert into public.notifications (user_id, kind, title, body, link) values (u.id, 'daily_reminder', '⏰ Please submit your daily update', 'It takes under 2 minutes.', '/updates');
      perform app.wa_enqueue(u.id, 'daily_reminder', '⏰ Please submit your NaukriSala daily update for today.', '/updates', 'reminder:' || u.id || ':' || d);
    end loop;
    done := jsonb_set(done, '{reminder}', to_jsonb(d::text));
  end if;
  if t >= (s->>'missing_after')::time and coalesce(done->>'missing', '') <> d::text then
    select string_agg(full_name, ', ' order by full_name) into names from public.users x where is_active and removed_at is null and not is_sample and role <> 'admin'
      and not exists (select 1 from public.daily_updates where user_id = x.id and day = d);
    if names is not null then
      for u in select id from public.users where role = 'admin' and is_active loop
        insert into public.notifications (user_id, kind, title, body, link) values (u.id, 'daily_missing', 'Daily updates missing', names, '/updates');
        perform app.wa_enqueue(u.id, 'daily_missing', 'Daily updates missing today: ' || names, '/updates', 'missing:' || u.id || ':' || d);
      end loop;
    end if;
    done := jsonb_set(done, '{missing}', to_jsonb(d::text));
  end if;
  insert into public.app_settings (key, value) values ('daily_update_sent', done) on conflict (key) do update set value = excluded.value;
end $$;

---------------------------------------------------------------- WhatsApp outbox (official Cloud API, sent by the wa-dispatch edge function)
create table public.whatsapp_messages (
  id bigint generated always as identity primary key,
  event_type text not null, dedupe_key text unique, recipient_user_id uuid references public.users on delete set null, recipient_name text,
  number text not null, body text not null, template text, params jsonb not null default '[]',
  status text not null default 'queued' check (status in ('queued','retry','sending','sent','delivered','read','failed','skipped')),
  provider_id text, error text, attempts int not null default 0, next_try_at timestamptz not null default now(),
  created_at timestamptz not null default now(), sent_at timestamptz
);
create index whatsapp_queue_idx on public.whatsapp_messages (next_try_at) where status in ('queued','retry');
create index whatsapp_provider_idx on public.whatsapp_messages (provider_id);
alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_messages from anon, authenticated;
grant select on public.whatsapp_messages to authenticated;
create policy "admin reads whatsapp log" on public.whatsapp_messages for select to authenticated using (app.is_admin());

insert into public.app_settings (key, value) values ('whatsapp', jsonb_build_object(
  'events', jsonb_build_object('daily_update', true, 'daily_update_edit', false, 'daily_reminder', true, 'daily_missing', true, 'task', true, 'review', true,
    'review_result', true, 'escalation', true, 'lead', true, 'meeting_ready', true, 'proof', true, 'blocked', true, 'daily_update_team', false, 'digest', false),
  'templates', jsonb_build_object(
    'task', E'✅ {title}\n{body}\nOpen task: {link}', 'review', E'🕐 Task waiting for your review\n{title}\nApprove in CRM: {link}',
    'review_result', E'{title}\n{body}\nOpen: {link}', 'daily_update', E'{title}\n{body}\nOpen in CRM: {link}', 'default', E'{title}\n{body}\n{link}'),
  'meta_templates', jsonb_build_object(), 'quiet_start', '23:00', 'quiet_end', '07:00', 'quiet_exempt_admin', false, 'daily_cap', 60,
  'site_url', 'https://naukrisala-crm.vercel.app', 'dispatch_url', null))
on conflict (key) do nothing;
insert into public.app_settings (key, value) values ('whatsapp_status', '{"connected":false}') on conflict (key) do nothing;

-- Queue one WhatsApp message. Never raises: WhatsApp trouble must not block the CRM action.
create function app.wa_enqueue(p_user uuid, p_event text, p_text text, p_link text, p_dedupe text, p_urgent boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.users; s jsonb := (select value from public.app_settings where key = 'whatsapp'); t time := (now() at time zone 'Asia/Kolkata')::time; q1 time; q2 time; at timestamptz := now();
begin
  select * into u from public.users where id = p_user and is_active and removed_at is null;
  if u.id is null or u.whatsapp_number is null or not u.whatsapp_opt_in or s is null then return; end if;
  if not coalesce((s->'events'->>p_event)::boolean, false) then return; end if;
  q1 := coalesce(s->>'quiet_start', '23:00')::time; q2 := coalesce(s->>'quiet_end', '07:00')::time;
  if not (p_urgent and coalesce((s->>'quiet_exempt_admin')::boolean, false)) and (t >= q1 or t < q2) then
    at := ((app.today_ist() + case when t >= q1 then 1 else 0 end)::timestamp + q2) at time zone 'Asia/Kolkata';
  end if;
  insert into public.whatsapp_messages (event_type, dedupe_key, recipient_user_id, recipient_name, number, body, template, params, next_try_at)
  values (p_event, p_dedupe, u.id, u.full_name, u.whatsapp_number,
    left(replace(replace(replace(coalesce(s->'templates'->>p_event, s->'templates'->>'default'), '{title}', split_part(p_text, E'\n', 1)),
      '{body}', coalesce(nullif(substr(p_text, length(split_part(p_text, E'\n', 1)) + 2), ''), '')), '{link}', coalesce(s->>'site_url', '') || coalesce(p_link, '')), 1000),
    s->'meta_templates'->p_event->>'name', jsonb_build_array(split_part(p_text, E'\n', 1), coalesce(s->>'site_url', '') || coalesce(p_link, '')), at)
  on conflict (dedupe_key) do nothing;
exception when others then
  raise warning 'whatsapp enqueue skipped: %', sqlerrm;
end $$;

-- In-app notification, plus WhatsApp when that event is switched on. p_wa = false keeps it in-app only.
drop function app.notify(uuid, text, text, text, text);
create function app.notify(p_user uuid, p_kind text, p_title text, p_body text default null, p_link text default null, p_wa boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
declare nid bigint;
begin
  if p_user is null or p_user is not distinct from auth.uid() then return; end if;
  if not exists (select 1 from public.users where id = p_user and is_active and removed_at is null) then return; end if;
  insert into public.notifications (user_id, kind, title, body, link) values (p_user, p_kind, p_title, p_body, p_link) returning id into nid;
  if p_wa then perform app.wa_enqueue(p_user, p_kind, p_title || coalesce(E'\n' || p_body, ''), p_link, 'n:' || nid, app.is_admin()); end if;
end $$;

-- Review requests to Admin also go out on WhatsApp (one per request; merged ones share a line in-app).
create or replace function app.notify_admins_review(p_title text, p_link text default '/tasks/review') returns void
language plpgsql security definer set search_path = '' as $$
declare a record; n int; nid bigint;
begin
  for a in select id from public.users where role = 'admin' and is_active and id is distinct from auth.uid() loop
    select count(*) into n from public.notifications where user_id = a.id and kind = 'review' and read_at is null and created_at > now() - interval '10 minutes';
    if n >= 5 then
      select count(*) into n from public.tasks where approval_status = 'pending';
      delete from public.notifications where user_id = a.id and kind = 'review' and read_at is null and created_at > now() - interval '10 minutes';
      insert into public.notifications (user_id, kind, title, link) values (a.id, 'review', n || ' tasks are waiting for your review', p_link);
    else
      insert into public.notifications (user_id, kind, title, link) values (a.id, 'review', p_title, p_link) returning id into nid;
      perform app.wa_enqueue(a.id, 'review', p_title, p_link, 'n:' || nid);
    end if;
  end loop;
end $$;

-- Admin assigning a task: the WhatsApp line names the due time and priority.
create or replace function app.task_wa_detail(t public.tasks) returns text language sql stable set search_path = '' as $$
  select 'Due: ' || coalesce(to_char(t.due_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM'), 'not set') || ' · Priority: ' || initcap(t.priority)
$$;

create function public.wa_test() returns void language plpgsql security definer set search_path = '' as $$
declare u public.users;
begin
  perform app.require_admin();
  select * into u from public.users where id = auth.uid();
  if u.whatsapp_number is null then raise exception 'Add your own WhatsApp number in Team members first.' using errcode = 'P0001'; end if;
  insert into public.whatsapp_messages (event_type, recipient_user_id, recipient_name, number, body)
  values ('test', u.id, u.full_name, u.whatsapp_number, '✅ NaukriSala CRM test message. WhatsApp notifications are working.');
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'whatsapp_test', 'setting', 'whatsapp', 'WhatsApp');
end $$;
create function public.wa_retry(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.whatsapp_messages set status = 'queued', next_try_at = now(), error = null where id = p_id and status in ('failed','skipped');
  if not found then raise exception 'Only failed messages can be retried.' using errcode = 'P0001'; end if;
end $$;
create function public.wa_settings_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.app_settings set value = value || (p - 'dispatch_url' - 'site_url') where key = 'whatsapp';
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes) values (auth.uid(), app.actor_name(), 'whatsapp_settings_changed', 'setting', 'whatsapp', 'WhatsApp', p - 'templates');
end $$;
create function public.daily_update_settings_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if not (coalesce(p->>'due', '20:30') ~ '^\d{2}:\d{2}$') then raise exception 'Pick a time.' using errcode = 'P0001'; end if;
  update public.app_settings set value = value || p where key = 'daily_update';
end $$;

-- For the dispatcher only (service role): claim a batch, report results.
create function public.wa_claim(p_limit int default 20) returns setof public.whatsapp_messages language plpgsql security definer set search_path = '' as $$
declare cap int := coalesce(((select value from public.app_settings where key = 'whatsapp')->>'daily_cap')::int, 60);
begin
  return query update public.whatsapp_messages w set status = 'sending', attempts = attempts + 1
  where w.id in (select x.id from public.whatsapp_messages x where x.status in ('queued','retry') and x.next_try_at <= now()
      and (select count(*) from public.whatsapp_messages y where y.number = x.number and y.status in ('sent','delivered','read') and y.sent_at > now() - interval '24 hours') < cap
    order by x.id limit p_limit for update skip locked)
  returning w.*;
end $$;
create function public.wa_report(p_id bigint, p_ok boolean, p_provider_id text default null, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.whatsapp_messages; a record;
begin
  select * into m from public.whatsapp_messages where id = p_id;
  if m.id is null then return; end if;
  if p_ok then update public.whatsapp_messages set status = 'sent', provider_id = p_provider_id, sent_at = now(), error = null where id = p_id;
  elsif m.attempts < 3 then update public.whatsapp_messages set status = 'retry', error = left(p_error, 500), next_try_at = now() + (interval '1 minute' * (case m.attempts when 1 then 1 else 5 end)) where id = p_id;
  else
    update public.whatsapp_messages set status = 'failed', error = left(p_error, 500) where id = p_id;
    for a in select id from public.users where role = 'admin' and is_active loop
      insert into public.notifications (user_id, kind, title, body, link) values (a.id, 'wa_failed', 'WhatsApp message failed to ' || coalesce(m.recipient_name, 'someone'), left(p_error, 200), '/settings/whatsapp');
    end loop;
  end if;
end $$;
create function public.wa_status_update(p_provider_id text, p_status text) returns void language sql security definer set search_path = '' as $$
  update public.whatsapp_messages set status = p_status where provider_id = p_provider_id and p_status in ('delivered','read','failed')
    and not (status = 'read' and p_status = 'delivered')
$$;
create function public.wa_set_status(p jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.app_settings (key, value) values ('whatsapp_status', p || jsonb_build_object('checked_at', now())) on conflict (key) do update set value = excluded.value
$$;

-- Wake the dispatcher the moment something is queued (live project only; needs pg_net).
create function app.wa_wake() returns trigger language plpgsql security definer set search_path = '' as $$
declare url text := (select value->>'dispatch_url' from public.app_settings where key = 'whatsapp');
begin
  if url is not null then
    begin perform net.http_post(url := url, body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb);
    exception when others then raise warning 'wake skipped: %', sqlerrm; end;
  end if;
  return null;
end $$;
create trigger wa_wake after insert on public.whatsapp_messages for each statement execute function app.wa_wake();

---------------------------------------------------------------- workflow + reports
-- One row per person the caller may see. Managers also get other Managers' headline numbers.
create function public.team_workflow(p_from date default null, p_to date default null) returns table (
  id uuid, full_name text, role public.user_role, manager_id uuid, is_active boolean, removed boolean, peer boolean,
  calls bigint, connected bigint, demos bigint, tasks_done bigint, overdue bigint, open_leads bigint, enrolled bigint, updates bigint, update_today boolean, last_activity timestamptz, has_whatsapp boolean)
language sql stable security definer set search_path = '' as $$
  with r as (select coalesce(p_from, app.today_ist()) f, coalesce(p_to, coalesce(p_from, app.today_ist())) t),
  b as (select (r.f::timestamp at time zone 'Asia/Kolkata') s, ((r.t + 1)::timestamp at time zone 'Asia/Kolkata') e, r.f, r.t from r),
  ppl as (select u.*, not app.can_see_user(u.id) as peer from public.users u
    where app.is_active_user() and u.removed_at is null and (app.can_see_user(u.id) or (app.my_role() = 'manager' and u.role = 'manager' and u.is_active)))
  select p.id, p.full_name, p.role, p.manager_id, p.is_active, p.removed_at is not null, p.peer,
    (select count(*) from public.calls c, b where c.caller_id = p.id and c.created_at >= b.s and c.created_at < b.e),
    (select count(*) from public.calls c, b where c.caller_id = p.id and c.created_at >= b.s and c.created_at < b.e and c.outcome not in ('no_answer','busy','switched_off','wrong_number')),
    (select count(*) from public.calls c, b where c.caller_id = p.id and c.created_at >= b.s and c.created_at < b.e and c.outcome = 'demo_booked'),
    (select count(*) from public.tasks t, b where t.assignee_id = p.id and t.status = 'completed' and t.completed_at >= b.s and t.completed_at < b.e),
    (select count(*) from public.tasks t where t.assignee_id = p.id and t.approval_status in ('not_required','approved') and t.status in ('todo','in_progress','blocked') and t.due_at < now()),
    (select count(*) from public.leads l where l.owner_id = p.id and l.stage not in ('enrolled','lost','not_interested','wrong_number')),
    (select count(*) from public.activities a, b where a.kind = 'stage' and a.meta->>'to' = 'enrolled' and a.created_at >= b.s and a.created_at < b.e and exists (select 1 from public.leads l where l.id = a.lead_id and l.owner_id = p.id)),
    (select count(*) from public.daily_updates d, b where d.user_id = p.id and d.day between b.f and b.t),
    exists (select 1 from public.daily_updates d where d.user_id = p.id and d.day = app.today_ist()),
    greatest(p.last_seen_at, (select max(created_at) from public.activities a where a.actor_id = p.id)),
    p.whatsapp_number is not null and p.whatsapp_opt_in
  from ppl p
  order by case p.role when 'admin' then 0 when 'manager' then 1 else 2 end, p.full_name
$$;

---------------------------------------------------------------- schedules
do $$ begin
  perform cron.schedule('naukrisala-daily-tick', '*/15 * * * *', 'select app.daily_tick()');
exception when others then raise notice 'pg_cron not available here: %', sqlerrm;
end $$;

---------------------------------------------------------------- grants
revoke execute on all functions in schema app from public;
grant execute on function app.is_active_user(), app.is_admin(), app.can_see_user(uuid), app.can_see_lead(uuid, uuid), app.my_role(), app.can_see_task(uuid),
  app.can_see_meeting(uuid), app.can_manage_meeting(uuid, text) to authenticated;
revoke execute on function public.admin_set_whatsapp(uuid, text, boolean), public.admin_removal_check(uuid), public.admin_remove_user(uuid, uuid, text),
  public.my_day_stats(), public.daily_update_submit(jsonb), public.wa_test(), public.wa_retry(bigint), public.wa_settings_save(jsonb), public.daily_update_settings_save(jsonb),
  public.team_workflow(date, date), public.wa_claim(int), public.wa_report(bigint, boolean, text, text), public.wa_status_update(text, text), public.wa_set_status(jsonb) from public, anon;
revoke execute on function public.wa_claim(int), public.wa_report(bigint, boolean, text, text), public.wa_status_update(text, text), public.wa_set_status(jsonb) from authenticated;
grant execute on function public.admin_set_whatsapp(uuid, text, boolean), public.admin_removal_check(uuid), public.admin_remove_user(uuid, uuid, text),
  public.my_day_stats(), public.daily_update_submit(jsonb), public.wa_test(), public.wa_retry(bigint), public.wa_settings_save(jsonb), public.daily_update_settings_save(jsonb),
  public.team_workflow(date, date) to authenticated;
do $$ begin
  grant execute on function public.wa_claim(int), public.wa_report(bigint, boolean, text, text), public.wa_status_update(text, text), public.wa_set_status(jsonb) to service_role;
exception when undefined_object then null; end $$;
