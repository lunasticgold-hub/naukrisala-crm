-- NaukriSala CRM: Admin review gate for tasks, notifications, daily digest, website-lead webhook, meetings + note taker.
-- Rule: only Admin-assigned, self-assigned and system tasks go live at once. Everything else waits in Admin's Review Queue.

---------------------------------------------------------------- task review gate
create type public.approval_status as enum ('not_required','pending','approved','sent_back','rejected');
alter table public.tasks
  add column approval_status public.approval_status not null default 'not_required',
  add column approved_by uuid references public.users,
  add column approved_at timestamptz,
  add column admin_comment text,
  add column source_type text not null default 'manual' check (source_type in ('manual','meeting','call','system')),
  add column source_meeting_id uuid,
  add column source_quote text,
  add column source_ts int,
  add column needs_confirmation boolean not null default false,
  add column submitted_at timestamptz not null default now();
update public.tasks set source_type = 'call' where is_auto;
create index tasks_approval_idx on public.tasks (approval_status) where approval_status in ('pending','sent_back');

create function app.task_auto_source() returns trigger language plpgsql set search_path = '' as $$
begin if new.is_auto and new.source_type = 'manual' then new.source_type := 'call'; end if; return new; end $$;
create trigger task_auto_source before insert on public.tasks for each row execute function app.task_auto_source();

-- Who may see a task: Admin, the person who assigned it, or (once live) the assignee and their managers.
create function app.can_see_task(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks t where t.id = p and app.is_active_user() and (
    app.is_admin() or t.assigner_id = auth.uid()
    or (t.approval_status in ('not_required','approved') and app.can_see_user(t.assignee_id))))
$$;
grant execute on function app.can_see_task(uuid) to authenticated;
drop policy "see my chain's tasks" on public.tasks;
create policy "see tasks" on public.tasks for select to authenticated using (app.is_active_user() and (
  app.is_admin() or assigner_id = auth.uid() or (approval_status in ('not_required','approved') and app.can_see_user(assignee_id))));
drop policy "see timeline" on public.activities;
create policy "see timeline" on public.activities for select to authenticated using (app.is_active_user() and (
  (lead_id is not null and exists (select 1 from public.leads l where l.id = lead_id and app.can_see_lead(l.owner_id, l.id)))
  or (lead_id is null and task_id is not null and app.can_see_task(task_id))));

---------------------------------------------------------------- notifications
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users on delete cascade,
  kind text not null, title text not null, body text, link text, read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, id desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
create policy "my notifications" on public.notifications for select to authenticated using (user_id = auth.uid());

create function app.notify(p_user uuid, p_kind text, p_title text, p_body text default null, p_link text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user is not distinct from auth.uid() then return; end if;
  if not exists (select 1 from public.users where id = p_user and is_active) then return; end if;
  insert into public.notifications (user_id, kind, title, body, link) values (p_user, p_kind, p_title, p_body, p_link);
end $$;

-- Tell every Admin that something waits for review. More than 5 in 10 minutes are merged into one line.
create function app.notify_admins_review(p_title text, p_link text default '/tasks/review') returns void
language plpgsql security definer set search_path = '' as $$
declare a record; n int;
begin
  for a in select id from public.users where role = 'admin' and is_active and id is distinct from auth.uid() loop
    select count(*) into n from public.notifications where user_id = a.id and kind = 'review' and read_at is null and created_at > now() - interval '10 minutes';
    if n >= 5 then
      select count(*) into n from public.tasks where approval_status = 'pending';
      delete from public.notifications where user_id = a.id and kind = 'review' and read_at is null and created_at > now() - interval '10 minutes';
      insert into public.notifications (user_id, kind, title, link) values (a.id, 'review', n || ' tasks are waiting for your review', p_link);
    else
      insert into public.notifications (user_id, kind, title, link) values (a.id, 'review', p_title, p_link);
    end if;
  end loop;
end $$;

create function public.notifications_read(p_ids bigint[] default null) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids))
$$;

create function app.task_audit(p_action text, t public.tasks, p_changes jsonb default '{}') returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (auth.uid(), app.actor_name(), p_action, 'task', t.id::text, t.title, coalesce(p_changes, '{}'))
$$;
create function app.uname(p uuid) returns text language sql stable security definer set search_path = '' as
$$ select full_name from public.users where id = p $$;

---------------------------------------------------------------- create / review / resubmit
drop function public.task_create(jsonb);
create function public.task_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare who uuid := coalesce(nullif(p->>'assignee_id', '')::uuid, auth.uid()); tid uuid; lid uuid := nullif(p->>'lead_id', '')::uuid;
  live boolean; t public.tasks; par uuid := nullif(p->>'parent_id', '')::uuid; mid uuid := nullif(p->>'meeting_id', '')::uuid;
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'title'), '') is null or char_length(btrim(p->>'title')) < 2 then raise exception 'Write what needs to be done.' using errcode = 'P0001', hint = 'title'; end if;
  if not exists (select 1 from public.users where id = who and is_active) then raise exception 'Pick someone from the team.' using errcode = 'P0001', hint = 'assignee_id'; end if;
  if lid is not null then perform app.lead_check(lid); end if;
  if mid is not null and not app.can_see_meeting(mid) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  if par is not null and not app.can_see_task(par) then raise exception 'Main task not found.' using errcode = 'P0001'; end if;
  live := app.is_admin() or who = auth.uid();
  insert into public.tasks (title, description, type, lead_id, assignee_id, assigner_id, priority, due_at, proof_required, parent_id,
    approval_status, approved_by, approved_at, source_type, source_meeting_id, source_quote, source_ts, needs_confirmation)
  values (btrim(p->>'title'), nullif(btrim(p->>'description'), ''), coalesce(nullif(p->>'type', ''), 'Other'), lid, who, auth.uid(),
    coalesce(nullif(p->>'priority', ''), 'normal'), nullif(p->>'due_at', '')::timestamptz, coalesce((p->>'proof_required')::boolean, false), par,
    case when live and mid is null then 'not_required' else 'pending' end::public.approval_status,
    case when live and mid is null and who <> auth.uid() then auth.uid() end, case when live and mid is null and who <> auth.uid() then now() end,
    case when mid is not null then 'meeting' else 'manual' end, mid, nullif(btrim(p->>'source_quote'), ''), nullif(p->>'source_ts', '')::int,
    coalesce((p->>'needs_confirmation')::boolean, false))
  returning * into t;
  if t.approval_status = 'not_required' then
    perform app.log(lid, 'task', 'Task added: ' || t.title || ' → ' || app.uname(who), jsonb_build_object('task_id', t.id), case when lid is null then t.id end);
    perform app.notify(who, 'task', 'New task: ' || t.title, 'From ' || app.actor_name(), '/tasks');
  else
    perform app.log(null, 'task', 'Sent for Admin review: ' || t.title || ' → ' || app.uname(who), jsonb_build_object('task_id', t.id), t.id);
    perform app.task_audit('task_sent_for_review', t, jsonb_build_object('assignee', app.uname(who)));
    if mid is null then perform app.notify_admins_review(app.actor_name() || ' wants to give ' || app.uname(who) || ' a task: ' || t.title); end if;
  end if;
  return jsonb_build_object('id', t.id, 'live', t.approval_status = 'not_required');
end $$;

-- Admin's decisions. Edits (title, assignee, due, priority) can be applied while approving.
create function public.task_review(p_ids uuid[], p_action text, p_comment text default null, p_patch jsonb default null) returns int
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; n int := 0; who uuid;
begin
  perform app.require_admin();
  if p_action not in ('approve','send_back','reject') then raise exception 'Unknown action.' using errcode = 'P0001'; end if;
  if p_action in ('send_back','reject') and nullif(btrim(p_comment), '') is null then
    raise exception '%', case when p_action = 'reject' then 'Give a reason for rejecting.' else 'Write what should change.' end using errcode = 'P0001', hint = 'comment';
  end if;
  for t in select * from public.tasks where id = any(p_ids) and approval_status = 'pending' for update loop
    if p_action = 'approve' then
      who := coalesce(nullif(p_patch->>'assignee_id', '')::uuid, t.assignee_id);
      if not exists (select 1 from public.users where id = who and is_active) then raise exception 'That person is switched off. Pick someone else.' using errcode = 'P0001'; end if;
      update public.tasks set approval_status = 'approved', approved_by = auth.uid(), approved_at = now(), status = 'todo', assignee_id = who,
        title = coalesce(nullif(btrim(p_patch->>'title'), ''), title), priority = coalesce(nullif(p_patch->>'priority', ''), priority),
        due_at = case when p_patch ? 'due_at' then nullif(p_patch->>'due_at', '')::timestamptz else due_at end,
        admin_comment = nullif(btrim(p_comment), ''), needs_confirmation = false, updated_at = now()
      where id = t.id returning * into t;
      perform app.log(t.lead_id, 'task', 'Task approved: ' || t.title || ' → ' || app.uname(t.assignee_id), jsonb_build_object('task_id', t.id), case when t.lead_id is null then t.id end);
      perform app.task_audit('task_approved', t, coalesce(p_patch, '{}'));
      perform app.notify(t.assignee_id, 'task', 'New task: ' || t.title, case when t.source_type = 'meeting' then 'From a meeting, approved by ' || app.actor_name() else 'From ' || coalesce(app.uname(t.assigner_id), 'the team') || ', approved by ' || app.actor_name() end, '/tasks');
      perform app.notify(t.assigner_id, 'review_result', 'Approved: ' || t.title, null, '/tasks?view=sent');
    elsif p_action = 'send_back' then
      update public.tasks set approval_status = 'sent_back', admin_comment = btrim(p_comment), updated_at = now() where id = t.id returning * into t;
      perform app.log(null, 'task', 'Sent back by Admin: ' || btrim(p_comment), jsonb_build_object('task_id', t.id), t.id);
      perform app.task_audit('task_sent_back', t, jsonb_build_object('comment', btrim(p_comment)));
      perform app.notify(t.assigner_id, 'review_result', 'Sent back: ' || t.title, btrim(p_comment), '/tasks?view=sent');
    else
      update public.tasks set approval_status = 'rejected', status = 'cancelled', admin_comment = btrim(p_comment), updated_at = now() where id = t.id returning * into t;
      perform app.log(null, 'task', 'Rejected by Admin: ' || btrim(p_comment), jsonb_build_object('task_id', t.id), t.id);
      perform app.task_audit('task_rejected', t, jsonb_build_object('reason', btrim(p_comment)));
      perform app.notify(t.assigner_id, 'review_result', 'Not approved: ' || t.title, btrim(p_comment), '/tasks?view=sent');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

create function public.task_resubmit(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_id;
  if t.id is null or t.assigner_id is distinct from auth.uid() or t.approval_status <> 'sent_back' then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  update public.tasks set approval_status = 'pending', submitted_at = now(), updated_at = now(),
    title = coalesce(nullif(btrim(p->>'title'), ''), title), description = coalesce(nullif(btrim(p->>'description'), ''), description),
    assignee_id = coalesce(nullif(p->>'assignee_id', '')::uuid, assignee_id), priority = coalesce(nullif(p->>'priority', ''), priority),
    due_at = case when p ? 'due_at' then nullif(p->>'due_at', '')::timestamptz else due_at end
  where id = p_id returning * into t;
  perform app.log(null, 'task', 'Sent for review again', jsonb_build_object('task_id', t.id), t.id);
  perform app.task_audit('task_resubmitted', t);
  perform app.notify_admins_review(app.actor_name() || ' changed and resent a task: ' || t.title);
end $$;

-- Status changes only on live tasks. The assigner may cancel a task that is still waiting for review.
drop function public.task_set_status(uuid, public.task_status, text);
create function public.task_set_status(p_id uuid, p_status public.task_status, p_text text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; mine boolean; boss boolean;
begin
  select * into t from public.tasks where id = p_id;
  if t.id is null or not app.can_see_task(p_id) then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  if t.approval_status not in ('not_required','approved') then
    if p_status = 'cancelled' and t.assigner_id = auth.uid() then
      update public.tasks set status = 'cancelled', approval_status = 'rejected', admin_comment = 'Withdrawn by ' || app.actor_name(), updated_at = now() where id = p_id;
      perform app.task_audit('task_withdrawn', t); return;
    end if;
    raise exception 'This task is waiting for Admin review.' using errcode = 'P0001';
  end if;
  mine := t.assignee_id = auth.uid(); boss := t.assigner_id = auth.uid() or app.is_admin() or (app.can_see_user(t.assignee_id) and t.assignee_id <> auth.uid());
  if p_status = 'completed' and t.proof_required and not boss then
    if nullif(btrim(p_text), '') is null then raise exception 'Add proof of work first (a link or a short note).' using errcode = 'P0001', hint = 'proof'; end if;
    p_status := 'submitted';
  end if;
  if p_status = 'blocked' and nullif(btrim(p_text), '') is null then raise exception 'Say what is blocking you.' using errcode = 'P0001', hint = 'reason'; end if;
  if not (mine or boss) then raise exception 'Only the assignee or their manager can change this task.' using errcode = '42501'; end if;
  update public.tasks set status = p_status, updated_at = now(),
    proof = case when p_status = 'submitted' then btrim(p_text) else proof end,
    block_reason = case when p_status = 'blocked' then btrim(p_text) else block_reason end,
    review_comment = case when p_status in ('todo','in_progress') and t.status = 'submitted' then nullif(btrim(p_text), '') else review_comment end,
    completed_at = case when p_status = 'completed' then now() else null end
  where id = p_id;
  perform app.log(t.lead_id, 'task', case p_status when 'completed' then 'Task done: ' when 'submitted' then 'Sent for review: ' when 'blocked' then 'Task blocked: '
    when 'cancelled' then 'Task cancelled: ' when 'in_progress' then case when t.status = 'submitted' then 'Sent back: ' else 'Task started: ' end else 'Task reopened: ' end
    || t.title || coalesce(' (' || nullif(btrim(p_text), '') || ')', ''), jsonb_build_object('task_id', p_id, 'status', p_status), case when t.lead_id is null then p_id end);
  if p_status = 'submitted' then perform app.notify(coalesce(t.assigner_id, (select manager_id from public.users where id = t.assignee_id)), 'proof', 'Proof sent: ' || t.title, 'From ' || app.actor_name(), '/tasks?view=sent'); end if;
  if p_status = 'blocked' then perform app.notify(coalesce(t.assigner_id, (select manager_id from public.users where id = t.assignee_id)), 'blocked', 'Blocked: ' || t.title, btrim(p_text), '/tasks?view=sent'); end if;
  if t.status = 'submitted' and p_status = 'completed' then perform app.notify(t.assignee_id, 'proof', 'Proof approved: ' || t.title, null, '/tasks'); end if;
  if t.status = 'submitted' and p_status = 'in_progress' then perform app.notify(t.assignee_id, 'proof', 'Proof sent back: ' || t.title, nullif(btrim(p_text), ''), '/tasks'); end if;
end $$;

---------------------------------------------------------------- daily digest + escalation (runs 9:00 IST)
create function app.daily_digest() returns int language plpgsql security definer set search_path = '' as $$
declare u record; due int; late int; pend int; oldest timestamptz; team int; n int := 0;
begin
  for u in select id, role, manager_id from public.users where is_active and not is_sample loop
    select count(*) filter (where due_at::date = (now() at time zone 'Asia/Kolkata')::date), count(*) filter (where due_at < now())
      into due, late from public.tasks where assignee_id = u.id and approval_status in ('not_required','approved') and status in ('todo','in_progress','blocked');
    if due + late > 0 then
      insert into public.notifications (user_id, kind, title, body, link) values (u.id, 'digest', 'Good morning: ' || due || ' tasks due today' || case when late > 0 then ', ' || late || ' overdue' else '' end, null, '/tasks');
      n := n + 1;
    end if;
    if u.role = 'admin' then
      select count(*), min(submitted_at) into pend, oldest from public.tasks where approval_status = 'pending';
      if pend > 0 then
        insert into public.notifications (user_id, kind, title, body, link) values (u.id, 'review', pend || ' tasks waiting for your review',
          case when oldest < now() - interval '24 hours' then 'Oldest is waiting since ' || to_char(oldest at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') end, '/tasks/review');
      end if;
    end if;
    if u.role in ('admin','manager') then
      select count(*) into team from public.tasks t join public.users a on a.id = t.assignee_id
      where t.approval_status in ('not_required','approved') and t.status in ('todo','in_progress','blocked') and t.due_at < now() - interval '24 hours'
        and t.assignee_id <> u.id and (u.role = 'admin' or a.manager_id = u.id);
      if team > 0 then insert into public.notifications (user_id, kind, title, link) values (u.id, 'escalation', team || ' team tasks are overdue by more than a day', '/tasks?view=team'); end if;
    end if;
  end loop;
  return n;
end $$;
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('naukrisala-daily-digest', '30 3 * * *', 'select app.daily_digest()');
exception when others then raise notice 'pg_cron not available here: %', sqlerrm;
end $$;

---------------------------------------------------------------- website lead webhook
create function public.admin_new_webhook_token() returns text language plpgsql security definer set search_path = '' as $$
declare tok text := 'nsk_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  perform app.require_admin();
  insert into app.secrets (key, hash) values ('webhook_token', extensions.crypt(tok, extensions.gen_salt('bf', 8)))
  on conflict (key) do update set hash = excluded.hash;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'webhook_key_created', 'setting', 'webhook_token', 'Website lead key');
  return tok;
end $$;
create function public.webhook_configured() returns boolean language sql stable security definer set search_path = '' as
$$ select app.is_admin() and exists (select 1 from app.secrets where key = 'webhook_token') $$;

create function public.webhook_lead(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare h text; m text := app.mobile(p->>'mobile'); l public.leads; owner uuid; auto boolean; src text; new_id uuid; crs text;
begin
  select hash into h from app.secrets where key = 'webhook_token';
  if h is null or p_token is null or extensions.crypt(p_token, h) <> h then raise exception 'Wrong key.' using errcode = '42501'; end if;
  if m is null then raise exception 'mobile must be a 10-digit Indian number' using errcode = 'P0001'; end if;
  if nullif(btrim(p->>'full_name'), '') is null then raise exception 'full_name is required' using errcode = 'P0001'; end if;
  select * into l from public.leads where mobile = m;
  if l.id is not null then
    insert into public.activities (lead_id, actor_name, kind, summary, meta) values (l.id, 'Website', 'note', 'Enquired again via ' || coalesce(nullif(p->>'source', ''), 'website') || coalesce(': ' || nullif(btrim(p->>'notes'), ''), ''), jsonb_build_object('repeat', true));
    perform app.notify(l.owner_id, 'lead', 'Repeat enquiry: ' || l.full_name, null, '/leads/' || l.id);
    return jsonb_build_object('status', 'duplicate', 'id', l.id);
  end if;
  src := case when p->>'source' in ('Website Popup','Counselling Form','Contact Form','Chat','Call-back','Meta Ad','Google Ad','WhatsApp','Referral','Walk-in') then p->>'source' else 'Website Popup' end;
  crs := case when exists (select 1 from public.courses where name = p->>'course') then p->>'course' end;
  select (value)::text::boolean into auto from public.app_settings where key = 'auto_assign';
  if coalesce(auto, false) then owner := app.next_caller(); end if;
  insert into public.leads (full_name, mobile, whatsapp, email, city, course, source, source_url, priority, owner_id, stage, notes)
  values (left(btrim(p->>'full_name'), 80), m, coalesce(app.mobile(p->>'whatsapp'), m), nullif(lower(btrim(p->>'email')), ''), nullif(btrim(p->>'city'), ''), crs, src,
    left(nullif(p->>'source_url', ''), 500), 'hot', owner, case when owner is null then 'new' else 'assigned' end::public.lead_stage, left(nullif(btrim(p->>'notes'), ''), 2000))
  returning id into new_id;
  insert into public.activities (lead_id, actor_name, kind, summary) values (new_id, 'Website', 'created', 'Lead came in from ' || src);
  if owner is not null then
    insert into public.activities (lead_id, actor_name, kind, summary, meta) values (new_id, 'System', 'assigned', 'Assigned to ' || app.uname(owner), jsonb_build_object('to', owner));
    perform app.notify(owner, 'lead', 'New website lead: ' || btrim(p->>'full_name'), 'Call within 5 minutes', '/leads/' || new_id);
  else
    insert into public.notifications (user_id, kind, title, link) select id, 'lead', 'New unassigned website lead: ' || btrim(p->>'full_name'), '/leads/' || new_id
      from public.users where role in ('admin','manager') and is_active;
  end if;
  return jsonb_build_object('status', 'created', 'id', new_id);
end $$;

---------------------------------------------------------------- meetings + note taker
create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 200),
  platform text not null default 'google_meet' check (platform in ('google_meet','zoom','teams','in_person','upload','other')),
  link text, starts_at timestamptz, ends_at timestamptz, organiser_id uuid references public.users,
  status text not null default 'scheduled' check (status in ('scheduled','bot_joining','recording','processing','ready','failed','cancelled')),
  bot_status text not null default 'will_join' check (bot_status in ('will_join','joining','waiting_admit','recording','left','removed','skipped','not_connected','manual')),
  visibility text not null default 'attendees' check (visibility in ('attendees','admin_only')),
  series_key text, is_external boolean not null default false, lead_id uuid references public.leads on delete set null,
  recording_url text, provider text, provider_bot_id text, partial_at timestamptz, discarded_at timestamptz,
  created_by uuid references public.users, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index meetings_start_idx on public.meetings (starts_at desc);
create index meetings_series_idx on public.meetings (series_key) where series_key is not null;
create table public.meeting_attendees (
  id bigint generated always as identity primary key,
  meeting_id uuid not null references public.meetings on delete cascade, user_id uuid references public.users,
  display_name text not null, email text, is_external boolean not null default false
);
create index meeting_attendees_idx on public.meeting_attendees (meeting_id);
create index meeting_attendees_user_idx on public.meeting_attendees (user_id);
create table public.meeting_notes (
  meeting_id uuid primary key references public.meetings on delete cascade,
  summary text, decisions jsonb not null default '[]', discussion jsonb not null default '[]', open_questions jsonb not null default '[]',
  transcript jsonb not null default '[]', ai_version jsonb, versions jsonb not null default '[]',
  edited_by uuid references public.users, edited_at timestamptz
);
create table public.meeting_emails (
  id bigint generated always as identity primary key,
  meeting_id uuid not null references public.meetings on delete cascade, sent_by uuid references public.users, sent_by_name text,
  subject text not null, recipients jsonb not null, content jsonb not null, method text not null check (method in ('gmail','crm_domain','mail_app')),
  status text not null default 'sent' check (status in ('sent','failed','opened')), error text, created_at timestamptz not null default now()
);
create table public.meeting_bot_commands (
  id bigint generated always as identity primary key, meeting_id uuid not null references public.meetings on delete cascade,
  command text not null check (command in ('join','leave','discard')), created_by uuid, created_at timestamptz not null default now(), done_at timestamptz, result text
);
alter table public.tasks add constraint tasks_meeting_fk foreign key (source_meeting_id) references public.meetings on delete set null;

insert into public.app_settings (key, value) values ('note_taker', jsonb_build_object(
  'paused', false, 'provider_connected', false, 'join_organised', true, 'join_invited', true, 'external_off', true, 'manager_send', false, 'manager_remove', true,
  'retention_days', 180, 'proposed_in_email', 'omit', 'send_from', 'gmail', 'bot_name', 'NaukriSala Notes', 'bot_email', 'notes@naukrisala.in',
  'vocabulary', jsonb_build_array('NaukriSala','AML','KYC','Batch 9','SAP FICO','ServiceNow','Power BI','Workday','STOM'), 'removed_series', jsonb_build_array()))
on conflict (key) do nothing;

-- Caller: meetings they attend. Manager: plus meetings with anyone in their team. Admin: all. Admin-only meetings: Admin only.
create function app.can_see_meeting(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.meetings m where m.id = p and app.is_active_user() and (app.is_admin() or (m.visibility = 'attendees' and (
    (m.organiser_id is not null and app.can_see_user(m.organiser_id))
    or exists (select 1 from public.meeting_attendees a where a.meeting_id = m.id and a.user_id is not null and app.can_see_user(a.user_id))))))
$$;
create function app.can_manage_meeting(p uuid, p_what text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_admin() or exists (select 1 from public.meetings m where m.id = p and m.organiser_id = auth.uid() and app.my_role() = 'manager'
    and coalesce(((select value from public.app_settings where key = 'note_taker')->>case p_what when 'remove' then 'manager_remove' when 'send' then 'manager_send' else 'x' end)::boolean, p_what = 'edit'))
$$;
grant execute on function app.can_see_meeting(uuid), app.can_manage_meeting(uuid, text) to authenticated;

alter table public.meetings enable row level security;
alter table public.meeting_attendees enable row level security;
alter table public.meeting_notes enable row level security;
alter table public.meeting_emails enable row level security;
alter table public.meeting_bot_commands enable row level security;
revoke all on public.meetings, public.meeting_attendees, public.meeting_notes, public.meeting_emails, public.meeting_bot_commands from anon, authenticated;
grant select on public.meetings, public.meeting_attendees, public.meeting_notes, public.meeting_emails to authenticated;
create policy "see meetings" on public.meetings for select to authenticated using (app.can_see_meeting(id));
create policy "see attendees" on public.meeting_attendees for select to authenticated using (app.can_see_meeting(meeting_id));
create policy "see notes" on public.meeting_notes for select to authenticated using (app.can_see_meeting(meeting_id));
create policy "see send log" on public.meeting_emails for select to authenticated using (app.can_see_meeting(meeting_id));

create function app.meeting_audit(p_action text, p_id uuid, p_changes jsonb default '{}') returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (auth.uid(), app.actor_name(), p_action, 'meeting', p_id::text, (select title from public.meetings where id = p_id), coalesce(p_changes, '{}'))
$$;
create function app.bot_start_status(p_external boolean, p_series text) returns text language sql stable security definer set search_path = '' as $$
  select case when not coalesce((s.value->>'provider_connected')::boolean, false) then 'not_connected'
              when (s.value->>'paused')::boolean then 'skipped'
              when p_series is not null and s.value->'removed_series' ? p_series then 'removed'
              when p_external and coalesce((s.value->>'external_off')::boolean, true) then 'skipped'
              else 'will_join' end
  from public.app_settings s where s.key = 'note_taker'
$$;

create function public.meeting_create(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; lnk text := nullif(btrim(p->>'link'), ''); plat text; u uuid; e text; ext boolean := coalesce((p->>'is_external')::boolean, false);
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'title'), '') is null then raise exception 'Give the meeting a name.' using errcode = 'P0001', hint = 'title'; end if;
  plat := coalesce(nullif(p->>'platform', ''), case when lnk ilike '%meet.google.com%' then 'google_meet' when lnk ilike '%zoom.%' then 'zoom'
    when lnk ilike '%teams.microsoft%' or lnk ilike '%teams.live%' then 'teams' when lnk is null then 'in_person' else 'other' end);
  if lnk is not null and lnk !~* '^https://' then raise exception 'Paste the full meeting link, starting with https://' using errcode = 'P0001', hint = 'link'; end if;
  if nullif(p->>'lead_id', '') is not null then perform app.lead_check((p->>'lead_id')::uuid); end if;
  insert into public.meetings (title, platform, link, starts_at, ends_at, organiser_id, visibility, series_key, is_external, lead_id, bot_status, created_by)
  values (btrim(p->>'title'), plat, lnk, coalesce(nullif(p->>'starts_at', '')::timestamptz, now()), nullif(p->>'ends_at', '')::timestamptz, auth.uid(),
    case when app.is_admin() and p->>'visibility' = 'admin_only' then 'admin_only' else 'attendees' end, nullif(btrim(p->>'series_key'), ''), ext,
    nullif(p->>'lead_id', '')::uuid,
    case when plat in ('in_person','upload') then 'manual' else app.bot_start_status(ext, nullif(btrim(p->>'series_key'), '')) end, auth.uid())
  returning meetings.id into v_id;
  insert into public.meeting_attendees (meeting_id, user_id, display_name, email) select v_id, auth.uid(), full_name, email from public.users where users.id = auth.uid();
  for u in select (jsonb_array_elements_text(coalesce(p->'attendees', '[]')))::uuid loop
    if u <> auth.uid() then insert into public.meeting_attendees (meeting_id, user_id, display_name, email) select v_id, users.id, full_name, email from public.users where users.id = u and is_active; end if;
  end loop;
  for e in select lower(btrim(x)) from jsonb_array_elements_text(coalesce(p->'emails', '[]')) x loop
    if e ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then insert into public.meeting_attendees (meeting_id, display_name, email, is_external) values (v_id, split_part(e, '@', 1), e, true); end if;
  end loop;
  insert into public.meeting_notes (meeting_id) values (v_id);
  if (select bot_status from public.meetings where meetings.id = v_id) = 'will_join' then insert into public.meeting_bot_commands (meeting_id, command, created_by) values (v_id, 'join', auth.uid()); end if;
  perform app.meeting_audit('meeting_created', v_id);
  return v_id;
end $$;

-- Remove the note taker: this meeting / this and future in series / pause all. Keep partial notes or discard.
create function public.meeting_remove_bot(p_id uuid, p_scope text, p_keep boolean default true, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.meetings; live boolean; n int := 0;
begin
  select * into m from public.meetings where id = p_id;
  if m.id is null or not app.can_see_meeting(p_id) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  if not app.can_manage_meeting(p_id, 'remove') then raise exception 'Only the Admin (or the organising Manager) can remove the note taker.' using errcode = '42501'; end if;
  if p_scope not in ('this','series','all') then raise exception 'Pick what to remove.' using errcode = 'P0001'; end if;
  if p_scope = 'all' and not app.is_admin() then raise exception 'Only the Admin can pause the note taker for everyone.' using errcode = '42501'; end if;
  live := m.bot_status in ('joining','waiting_admit','recording');
  update public.meetings set bot_status = 'removed', updated_at = now(),
    partial_at = case when live then now() else partial_at end,
    status = case when live and p_keep then 'processing' when live then 'ready' else status end,
    recording_url = case when not p_keep then null else recording_url end,
    discarded_at = case when live and not p_keep then now() else discarded_at end
  where id = p_id;
  insert into public.meeting_bot_commands (meeting_id, command, created_by) values (p_id, case when live and not p_keep then 'discard' else 'leave' end, auth.uid());
  if live and not p_keep then
    update public.meeting_notes set transcript = '[]', summary = null, decisions = '[]', discussion = '[]', open_questions = '[]', ai_version = null where meeting_id = p_id;
  end if;
  if p_scope = 'series' and m.series_key is not null then
    update public.meetings set bot_status = 'removed', updated_at = now() where series_key = m.series_key and id <> p_id and starts_at > now() and bot_status in ('will_join','skipped','not_connected');
    get diagnostics n = row_count;
    update public.app_settings set value = jsonb_set(value, '{removed_series}', (value->'removed_series') || to_jsonb(m.series_key)) where key = 'note_taker' and not (value->'removed_series' ? m.series_key);
  elsif p_scope = 'all' then
    update public.app_settings set value = jsonb_set(value, '{paused}', 'true') where key = 'note_taker';
    update public.meetings set bot_status = 'skipped', updated_at = now() where starts_at > now() and bot_status = 'will_join' and id <> p_id;
  end if;
  perform app.meeting_audit(case when live and not p_keep then 'note_taker_removed_discarded' else 'note_taker_removed' end, p_id,
    jsonb_build_object('scope', p_scope, 'keep', p_keep, 'while_live', live, 'reason', nullif(btrim(p_reason), ''), 'future_meetings', n));
  return jsonb_build_object('live', live, 'future', n);
end $$;

create function public.meeting_add_bot(p_id uuid, p_scope text default 'this') returns void language plpgsql security definer set search_path = '' as $$
declare m public.meetings;
begin
  select * into m from public.meetings where id = p_id;
  if m.id is null or not app.can_manage_meeting(p_id, 'remove') then raise exception 'Only the Admin (or the organising Manager) can add the note taker.' using errcode = '42501'; end if;
  if p_scope = 'all' then perform app.require_admin(); update public.app_settings set value = jsonb_set(value, '{paused}', 'false') where key = 'note_taker'; end if;
  if m.series_key is not null and p_scope in ('series','all') then
    update public.app_settings set value = jsonb_set(value, '{removed_series}', coalesce((select jsonb_agg(x) from jsonb_array_elements(value->'removed_series') x where x <> to_jsonb(m.series_key)), '[]')) where key = 'note_taker';
    update public.meetings set bot_status = 'will_join', updated_at = now() where series_key = m.series_key and starts_at > now() and bot_status in ('removed','skipped');
  end if;
  if m.status in ('scheduled','bot_joining','recording') or m.starts_at > now() - interval '3 hours' then
    update public.meetings set bot_status = coalesce(nullif(app.bot_start_status(false, null), 'skipped'), 'will_join'), updated_at = now() where id = p_id;
    insert into public.meeting_bot_commands (meeting_id, command, created_by) values (p_id, 'join', auth.uid());
  end if;
  perform app.meeting_audit('note_taker_added', p_id, jsonb_build_object('scope', p_scope));
end $$;

create function public.meeting_save_notes(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare n public.meeting_notes;
begin
  if not app.can_see_meeting(p_id) or not app.can_manage_meeting(p_id, 'edit') then raise exception 'Only the Admin or the organising Manager can edit notes.' using errcode = '42501'; end if;
  select * into n from public.meeting_notes where meeting_id = p_id;
  update public.meeting_notes set
    versions = versions || jsonb_build_array(jsonb_build_object('at', now(), 'by', app.actor_name(), 'summary', n.summary, 'decisions', n.decisions, 'discussion', n.discussion, 'open_questions', n.open_questions)),
    summary = case when p ? 'summary' then nullif(btrim(p->>'summary'), '') else summary end,
    decisions = coalesce(p->'decisions', decisions), discussion = coalesce(p->'discussion', discussion), open_questions = coalesce(p->'open_questions', open_questions),
    transcript = coalesce(p->'transcript', transcript), edited_by = auth.uid(), edited_at = now()
  where meeting_id = p_id;
  update public.meetings set status = case when status in ('scheduled','processing','failed') and (p ? 'summary' or p ? 'transcript') then 'ready' else status end, updated_at = now() where id = p_id;
  perform app.meeting_audit('meeting_notes_edited', p_id);
end $$;

create function public.meeting_log_email(p_id uuid, p_subject text, p_recipients jsonb, p_content jsonb, p_method text, p_status text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_meeting(p_id, 'send') then raise exception 'Only the Admin can send meeting notes.' using errcode = '42501'; end if;
  insert into public.meeting_emails (meeting_id, sent_by, sent_by_name, subject, recipients, content, method, status, error)
  values (p_id, auth.uid(), app.actor_name(), p_subject, p_recipients, p_content, p_method, p_status, p_error);
  perform app.meeting_audit('meeting_notes_emailed', p_id, jsonb_build_object('to', p_recipients, 'method', p_method, 'status', p_status));
end $$;

create function public.meeting_delete(p_id uuid, p_what text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_what = 'recording' then update public.meetings set recording_url = null, discarded_at = now() where id = p_id; insert into public.meeting_bot_commands (meeting_id, command, created_by) values (p_id, 'discard', auth.uid());
  else perform app.meeting_audit('meeting_deleted', p_id); delete from public.meetings where id = p_id; return; end if;
  perform app.meeting_audit('recording_deleted', p_id);
end $$;

create function public.note_taker_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.app_settings set value = value || (p - 'removed_series' - 'provider_connected') where key = 'note_taker';
  if (p->>'paused')::boolean is false then update public.meetings set bot_status = 'will_join' where starts_at > now() and bot_status = 'skipped' and not is_external; end if;
end $$;

-- Data-only tables shared with the Admin: lock edits to functions.

---------------------------------------------------------------- grants
revoke execute on function public.task_create(jsonb), public.task_review(uuid[], text, text, jsonb), public.task_resubmit(uuid, jsonb),
  public.task_set_status(uuid, public.task_status, text), public.notifications_read(bigint[]), public.admin_new_webhook_token(), public.webhook_configured(),
  public.meeting_create(jsonb), public.meeting_remove_bot(uuid, text, boolean, text), public.meeting_add_bot(uuid, text), public.meeting_save_notes(uuid, jsonb),
  public.meeting_log_email(uuid, text, jsonb, jsonb, text, text, text), public.meeting_delete(uuid, text), public.note_taker_save(jsonb) from public, anon;
grant execute on function public.task_create(jsonb), public.task_review(uuid[], text, text, jsonb), public.task_resubmit(uuid, jsonb),
  public.task_set_status(uuid, public.task_status, text), public.notifications_read(bigint[]), public.admin_new_webhook_token(), public.webhook_configured(),
  public.meeting_create(jsonb), public.meeting_remove_bot(uuid, text, boolean, text), public.meeting_add_bot(uuid, text), public.meeting_save_notes(uuid, jsonb),
  public.meeting_log_email(uuid, text, jsonb, jsonb, text, text, text), public.meeting_delete(uuid, text), public.note_taker_save(jsonb) to authenticated;
revoke execute on function public.webhook_lead(text, jsonb) from public;
grant execute on function public.webhook_lead(text, jsonb) to anon, authenticated;
revoke execute on all functions in schema app from public;
grant execute on function app.is_active_user(), app.is_admin(), app.can_see_user(uuid), app.can_see_lead(uuid, uuid), app.my_role(), app.can_see_task(uuid),
  app.can_see_meeting(uuid), app.can_manage_meeting(uuid, text) to authenticated;

-- Everyone may assign to anyone, so everyone needs the names and titles of active colleagues (nothing else).
create function public.team_directory() returns table (id uuid, full_name text, role public.user_role)
language sql stable security definer set search_path = '' as $$
  select u.id, u.full_name, u.role from public.users u where app.is_active_user() and u.is_active and (not u.is_sample or app.is_admin() or u.id = auth.uid())
  order by case u.role when 'admin' then 0 when 'manager' then 1 else 2 end, u.full_name
$$;
revoke execute on function public.team_directory() from public, anon;
grant execute on function public.team_directory() to authenticated;
