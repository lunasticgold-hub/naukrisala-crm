-- NaukriSala CRM v3: Trash (30-day restore), Admin/Manager-only team sections, call comments, Brain chat (free AI by default) with hard caps.
--
-- Trash design: a deleted record is MOVED out of the live tables into public.trash_items (with everything linked to it), not just flagged.
-- So no list, count, report, search or AI answer can ever show a deleted record by mistake, and restore puts every row back as it was.

create function app.is_boss() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce(app.my_role() in ('admin','manager'), false) $$;
create function app.finance_ok() returns boolean language sql stable security definer set search_path = '' as
$$ select app.is_admin() or app.in_dept('finance') $$;

---------------------------------------------------------------- sample flag everywhere, set by itself from now on
alter table public.notifications add column is_sample boolean not null default false;
alter table public.calls add column is_sample boolean not null default false, add column comment_edited_at timestamptz;
alter table public.brain_pages add column is_sample boolean not null default false;
alter table public.daily_updates add column is_sample boolean not null default false;

create function app.link_id(p_link text, p_prefix text) returns uuid language sql immutable set search_path = '' as $$
  select case when p_link like p_prefix || '%' and substr(p_link, length(p_prefix) + 1, 36) ~ '^[0-9a-f-]{36}$' then substr(p_link, length(p_prefix) + 1, 36)::uuid end $$;
create function app.mark_sample() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_sample then return new; end if;
  if tg_table_name = 'leads' then new.is_sample := new.full_name ilike '[sample]%';
  elsif tg_table_name = 'tasks' then new.is_sample := new.title ilike '%[sample]%' or exists (select 1 from public.leads where id = new.lead_id and is_sample);
  elsif tg_table_name = 'calls' then new.is_sample := exists (select 1 from public.leads where id = new.lead_id and is_sample);
  elsif tg_table_name = 'brain_pages' then new.is_sample := new.title ilike '[sample]%';
  elsif tg_table_name = 'notifications' then new.is_sample := new.title ilike '%[sample]%' or coalesce(new.body, '') ilike '%[sample]%'
      or exists (select 1 from public.leads where id = app.link_id(new.link, '/leads/') and is_sample)
      or exists (select 1 from public.tasks where id = app.link_id(new.link, '/tasks?task=') and is_sample);
  end if;
  return new;
end $$;
update public.leads set is_sample = true where full_name ilike '[sample]%' and not is_sample;
update public.tasks t set is_sample = true where not is_sample and (title ilike '%[sample]%' or exists (select 1 from public.leads l where l.id = t.lead_id and l.is_sample));
update public.calls c set is_sample = true where exists (select 1 from public.leads l where l.id = c.lead_id and l.is_sample);
update public.notifications n set is_sample = true where title ilike '%[sample]%' or coalesce(body, '') ilike '%[sample]%'
  or exists (select 1 from public.leads where id = app.link_id(n.link, '/leads/') and is_sample) or exists (select 1 from public.tasks where id = app.link_id(n.link, '/tasks?task=') and is_sample);

-- Restoring must not fire "new task" logic again, so these triggers rest while the Trash functions work.
drop trigger task_auto_source on public.tasks; drop trigger task_defaults on public.tasks; drop trigger task_events on public.tasks; drop trigger lead_ref_set on public.leads;
create trigger task_auto_source before insert on public.tasks for each row when (current_setting('crm.trash', true) is distinct from '1') execute function app.task_auto_source();
create trigger task_defaults before insert or update on public.tasks for each row when (current_setting('crm.trash', true) is distinct from '1') execute function app.task_defaults();
create trigger task_events after insert or update on public.tasks for each row when (current_setting('crm.trash', true) is distinct from '1') execute function app.task_events();
create trigger lead_ref_set before insert on public.leads for each row when (current_setting('crm.trash', true) is distinct from '1') execute function app.lead_ref_set();
create trigger mark_sample before insert on public.leads for each row execute function app.mark_sample();
create trigger mark_sample before insert on public.tasks for each row execute function app.mark_sample();
create trigger mark_sample before insert on public.calls for each row execute function app.mark_sample();
create trigger mark_sample before insert on public.brain_pages for each row execute function app.mark_sample();
create trigger mark_sample before insert on public.notifications for each row execute function app.mark_sample();

create or replace function app.activity_lock() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_setting('crm.trash', true) = '1' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'UPDATE' and current_setting('crm.comment', true) = '1' and (new.id, new.lead_id, new.task_id, new.actor_id, new.kind, new.created_at) is not distinct from (old.id, old.lead_id, old.task_id, old.actor_id, old.kind, old.created_at) then return new; end if;
  if tg_op = 'DELETE' and old.lead_id is not null and not exists (select 1 from public.leads where id = old.lead_id) then return old; end if;
  if tg_op = 'DELETE' and old.lead_id is null and old.task_id is not null and not exists (select 1 from public.tasks where id = old.task_id) then return old; end if;
  raise exception 'History cannot be edited or deleted.' using errcode = 'P0001';
end $$;
create or replace function app.calls_locked() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_setting('crm.trash', true) = '1' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' and exists (select 1 from public.leads where id = old.lead_id) then raise exception 'Call records cannot be deleted.' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (new.lead_id, new.caller_id, new.outcome, new.duration_s, new.created_at) is distinct from (old.lead_id, old.caller_id, old.outcome, old.duration_s, old.created_at) then
    raise exception 'Call records cannot be changed.' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and new.note is distinct from old.note and current_setting('crm.comment', true) is distinct from '1' then raise exception 'Call records cannot be changed.' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

---------------------------------------------------------------- Trash
create table public.trash_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('lead','task','brain_page','daily_update','notification')),
  entity_id text not null, title text not null, owner_id uuid, is_private boolean not null default false, is_sample boolean not null default false,
  counts jsonb not null default '{}', data jsonb not null,
  deleted_by uuid, deleted_by_name text not null, deleted_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '30 days'
);
create index trash_items_time_idx on public.trash_items (deleted_at desc);
create index trash_items_entity_idx on public.trash_items (kind, entity_id);
alter table public.trash_items enable row level security;
revoke all on public.trash_items from anon, authenticated;       -- reached only through the functions below
create table app.file_purge (path text primary key, added_at timestamptz not null default now());

create function app.trash_audit(p_action text, t public.trash_items) returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (auth.uid(), app.actor_name(), p_action, t.kind, t.entity_id, t.title, t.counts || jsonb_build_object('trash_id', t.id, 'sample', t.is_sample))
$$;
-- Who may delete what. Members: own notifications, own daily update on the same day. Manager: leads and tasks in their chain. Admin: anything.
create function app.can_delete(p_kind text, p_id text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare u uuid; d date; priv boolean;
begin
  if not app.is_active_user() then return false; end if;
  if p_kind = 'notification' then return exists (select 1 from public.notifications where id = p_id::bigint and user_id = auth.uid()); end if;
  if app.is_admin() then return true; end if;
  if p_kind = 'daily_update' then select user_id, day into u, d from public.daily_updates where id = p_id::uuid; return u = auth.uid() and d = app.today_ist(); end if;
  if app.my_role() = 'manager' and p_kind = 'lead' then select owner_id into u from public.leads where id = p_id::uuid; return u is not null and app.can_see_user(u); end if;
  if app.my_role() = 'manager' and p_kind = 'task' then select assignee_id, is_private into u, priv from public.tasks where id = p_id::uuid; return u is not null and not priv and app.can_see_user(u); end if;
  return false;
end $$;
create function app.trash_visible(t public.trash_items) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (app.is_admin() or t.deleted_by = auth.uid()
    or (app.my_role() = 'manager' and t.kind in ('lead','task') and not t.is_private and t.owner_id is not null and app.can_see_user(t.owner_id)))
$$;
create function app.task_tree(p_ids uuid[]) returns uuid[] language sql stable security definer set search_path = '' as $$
  with recursive t as (select id from public.tasks where id = any(p_ids) union select c.id from public.tasks c join t on c.parent_id = t.id) select coalesce(array_agg(id), '{}') from t
$$;
create function app.linked_notifications(p_leads uuid[], p_tasks uuid[]) returns bigint[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from public.notifications where app.link_id(link, '/leads/') = any(p_leads) or app.link_id(link, '/tasks?task=') = any(p_tasks)
$$;

-- What goes along with these records. Shown before anything is deleted.
create function public.trash_preview(p_kind text, p_ids text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i text; ids uuid[]; tr uuid[]; blocked int := 0;
begin
  if not app.is_active_user() then return null; end if;
  foreach i in array p_ids loop if not app.can_delete(p_kind, i) then blocked := blocked + 1; end if; end loop;
  if blocked > 0 then return jsonb_build_object('blocked', blocked); end if;
  if p_kind = 'lead' then
    ids := p_ids::uuid[]; select app.task_tree(coalesce(array_agg(id), '{}')) into tr from public.tasks where lead_id = any(ids);
    return jsonb_build_object('calls', (select count(*) from public.calls where lead_id = any(ids)), 'tasks', cardinality(tr), 'open_tasks', (select count(*) from public.tasks where id = any(tr) and status in ('todo','in_progress','blocked','submitted')),
      'notifications', cardinality(app.linked_notifications(ids, tr)), 'meetings', (select count(*) from public.meetings where lead_id = any(ids)));
  elsif p_kind = 'task' then
    ids := p_ids::uuid[]; tr := app.task_tree(ids);
    return jsonb_build_object('subtasks', cardinality(tr) - (select count(*) from public.tasks where id = any(ids)), 'comments', (select count(*) from public.task_comments where task_id = any(tr)), 'notifications', cardinality(app.linked_notifications('{}', tr)));
  elsif p_kind = 'brain_page' then
    ids := p_ids::uuid[];
    return jsonb_build_object('versions', (select count(*) from public.brain_versions where page_id = any(ids)), 'linked_tasks', (select count(*) from public.tasks where brain_page_id = any(ids)));
  end if;
  return '{}';
end $$;

create function app.rows_of(p_table text, p_where text, p_ids anyarray) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; begin execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]'') from public.%I x where %s', p_table, p_where) into r using p_ids; return r; end $$;

create function app.trash_one(p_kind text, p_id text) returns uuid language plpgsql security definer set search_path = '' as $$
declare l public.leads; t public.tasks; b public.brain_pages; d public.daily_updates; tr uuid[]; nt bigint[]; dat jsonb; cnt jsonb; ti public.trash_items; kids int;
begin
  if p_kind = 'lead' then
    select * into l from public.leads where id = p_id::uuid for update;
    if l.id is null then return null; end if;
    select app.task_tree(coalesce(array_agg(id), '{}')) into tr from public.tasks where lead_id = l.id;
    nt := app.linked_notifications(array[l.id], tr);
    dat := jsonb_build_object('leads', app.rows_of('leads', 'x.id = any($1)', array[l.id]), 'tasks', app.rows_of('tasks', 'x.id = any($1)', tr), 'calls', app.rows_of('calls', 'x.lead_id = any($1)', array[l.id]),
      'activities', (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.activities a where a.lead_id = l.id or a.task_id = any(tr)), 'task_comments', app.rows_of('task_comments', 'x.task_id = any($1)', tr),
      'notifications', app.rows_of('notifications', 'x.id = any($1)', nt), 'meeting_links', (select coalesce(jsonb_agg(id), '[]') from public.meetings where lead_id = l.id),
      'founder_links', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'task', linked_task_id)), '[]') from public.founder_calls where linked_task_id = any(tr)));
    cnt := jsonb_build_object('calls', jsonb_array_length(dat->'calls'), 'tasks', cardinality(tr), 'notifications', cardinality(nt));
    insert into public.trash_items (kind, entity_id, title, owner_id, is_sample, counts, data, deleted_by, deleted_by_name) values ('lead', p_id, l.full_name, l.owner_id, l.is_sample, cnt, dat, auth.uid(), app.actor_name()) returning * into ti;
    delete from public.notifications where id = any(nt);
    delete from public.leads where id = l.id;
  elsif p_kind = 'task' then
    select * into t from public.tasks where id = p_id::uuid for update;
    if t.id is null then return null; end if;
    tr := app.task_tree(array[t.id]); nt := app.linked_notifications('{}', tr); kids := cardinality(tr) - 1;
    dat := jsonb_build_object('tasks', app.rows_of('tasks', 'x.id = any($1)', tr), 'task_comments', app.rows_of('task_comments', 'x.task_id = any($1)', tr),
      'activities', app.rows_of('activities', 'x.task_id = any($1) and x.lead_id is null', tr), 'activity_links', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'task', task_id)), '[]') from public.activities where task_id = any(tr) and lead_id is not null),
      'notifications', app.rows_of('notifications', 'x.id = any($1)', nt), 'call_links', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'task', task_id)), '[]') from public.calls where task_id = any(tr)),
      'founder_links', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'task', linked_task_id)), '[]') from public.founder_calls where linked_task_id = any(tr)));
    cnt := jsonb_build_object('subtasks', kids, 'comments', jsonb_array_length(dat->'task_comments'), 'notifications', cardinality(nt));
    insert into public.trash_items (kind, entity_id, title, owner_id, is_private, is_sample, counts, data, deleted_by, deleted_by_name) values ('task', p_id, t.title, t.assignee_id, t.is_private, t.is_sample, cnt, dat, auth.uid(), app.actor_name()) returning * into ti;
    update public.activities set task_id = null where task_id = any(tr) and lead_id is not null;       -- the lead's timeline keeps its lines
    delete from public.notifications where id = any(nt);
    delete from public.tasks where id = t.id;
    if t.lead_id is not null then perform app.log(t.lead_id, 'task', 'Task moved to Trash: ' || t.title); end if;
    if not t.is_sample and t.approval_status in ('not_required','approved') then perform app.event('task_deleted', 'task', p_id, t.department_id, t.assignee_id, app.actor_name() || ' moved a task to Trash: ' || t.title, t.is_private); end if;
  elsif p_kind = 'brain_page' then
    select * into b from public.brain_pages where id = p_id::uuid for update;
    if b.id is null then return null; end if;
    dat := jsonb_build_object('brain_pages', app.rows_of('brain_pages', 'x.id = any($1)', array[b.id]), 'brain_versions', app.rows_of('brain_versions', 'x.page_id = any($1)', array[b.id]),
      'brain_feedback', app.rows_of('brain_feedback', 'x.page_id = any($1)', array[b.id]), 'task_links', (select coalesce(jsonb_agg(id), '[]') from public.tasks where brain_page_id = b.id),
      'question_links', (select coalesce(jsonb_agg(id), '[]') from public.brain_questions where answered_page_id = b.id));
    cnt := jsonb_build_object('versions', jsonb_array_length(dat->'brain_versions'), 'linked_tasks', jsonb_array_length(dat->'task_links'));
    insert into public.trash_items (kind, entity_id, title, owner_id, is_private, is_sample, counts, data, deleted_by, deleted_by_name) values ('brain_page', p_id, b.title, b.owner_id, b.section = 'finance', b.is_sample, cnt, dat, auth.uid(), app.actor_name()) returning * into ti;
    delete from public.brain_pages where id = b.id;
  elsif p_kind = 'daily_update' then
    select * into d from public.daily_updates where id = p_id::uuid for update;
    if d.id is null then return null; end if;
    insert into public.trash_items (kind, entity_id, title, owner_id, is_sample, data, deleted_by, deleted_by_name)
    values ('daily_update', p_id, 'Daily update: ' || app.uname(d.user_id) || ', ' || to_char(d.day, 'DD Mon YYYY'), d.user_id, d.is_sample, jsonb_build_object('daily_updates', app.rows_of('daily_updates', 'x.id = any($1)', array[d.id])), auth.uid(), app.actor_name()) returning * into ti;
    delete from public.daily_updates where id = d.id;
  end if;
  perform app.trash_audit('moved_to_trash', ti);
  return ti.id;
end $$;

create function public.trash_delete(p_kind text, p_ids text[]) returns int language plpgsql security definer set search_path = '' as $$
declare i text; n int := 0;
begin
  if p_kind not in ('lead','task','brain_page','daily_update') or cardinality(p_ids) = 0 then raise exception 'Nothing to delete.' using errcode = 'P0001'; end if;
  foreach i in array p_ids loop
    if not app.can_delete(p_kind, i) then
      raise exception '%', case p_kind when 'daily_update' then 'You can delete only your own update, on the same day.' when 'brain_page' then 'Only Admin can delete Brain pages.'
        else 'You can delete only ' || p_kind || 's of people in your team. Members ask their manager or Admin.' end using errcode = '42501'; end if;
  end loop;
  perform set_config('crm.trash', '1', true);
  foreach i in array p_ids loop if app.trash_one(p_kind, i) is not null then n := n + 1; end if; end loop;
  perform set_config('crm.trash', '', true);
  return n;
end $$;

-- Own notifications: a few, or all of them. They go to Trash as one item.
create function app.trash_notifications(p_ids bigint[], p_sample boolean default false) returns int language plpgsql security definer set search_path = '' as $$
declare n int := cardinality(p_ids); ti public.trash_items;
begin
  if coalesce(n, 0) = 0 then return 0; end if;
  insert into public.trash_items (kind, entity_id, title, owner_id, is_sample, counts, data, deleted_by, deleted_by_name)
  values ('notification', p_ids[1]::text, case when n = 1 then (select 'Notification: ' || title from public.notifications where id = p_ids[1]) else n || case when p_sample then ' sample' else '' end || ' notifications' end,
    (select user_id from public.notifications where id = p_ids[1]), p_sample, jsonb_build_object('notifications', n), jsonb_build_object('notifications', app.rows_of('notifications', 'x.id = any($1)', p_ids)), auth.uid(), app.actor_name()) returning * into ti;
  delete from public.notifications where id = any(p_ids);
  perform app.trash_audit('moved_to_trash', ti);
  return n;
end $$;
create function public.notifications_delete(p_ids bigint[] default null) returns int language plpgsql security definer set search_path = '' as $$
declare mine bigint[];
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  select coalesce(array_agg(id), '{}') into mine from public.notifications where user_id = auth.uid() and (p_ids is null or id = any(p_ids));
  return app.trash_notifications(mine);
end $$;

create function public.trash_list() returns table (id uuid, kind text, title text, owner_name text, counts jsonb, is_sample boolean, deleted_by_name text, mine boolean, deleted_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.kind, t.title, app.uname(t.owner_id), t.counts, t.is_sample, t.deleted_by_name, t.deleted_by = auth.uid(), t.deleted_at, t.expires_at
  from public.trash_items t where app.trash_visible(t) order by t.deleted_at desc limit 500
$$;

create function app.trash_insert(p_table text, p_rows jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare cols text;
begin
  if coalesce(jsonb_array_length(p_rows), 0) = 0 then return; end if;
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute where attrelid = ('public.' || quote_ident(p_table))::regclass and attnum > 0 and not attisdropped and attgenerated = '' and (p_rows->0) ? attname;
  execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, $1)', p_table, cols) using p_rows;
end $$;

create function public.trash_restore(p_ids uuid[]) returns int language plpgsql security definer set search_path = '' as $$
declare ti public.trash_items; n int := 0; r jsonb; rows jsonb; x jsonb; own uuid[]; fallback uuid; who uuid;
begin
  for ti in select * from public.trash_items where id = any(p_ids) order by case kind when 'brain_page' then 0 when 'lead' then 1 when 'task' then 2 else 3 end, deleted_at for update loop
    if not app.trash_visible(ti) then raise exception 'You cannot restore this item.' using errcode = '42501'; end if;
    perform set_config('crm.trash', '1', true);
    if ti.kind = 'lead' and exists (select 1 from public.leads where mobile = ti.data->'leads'->0->>'mobile') then
      raise exception '% cannot be restored: a lead with the same mobile number was added again.', ti.title using errcode = 'P0001'; end if;
    if ti.kind = 'daily_update' and exists (select 1 from public.daily_updates where user_id = ti.owner_id and day = (ti.data->'daily_updates'->0->>'day')::date) then
      raise exception 'A newer update for that day exists already. Delete it first to restore this one.' using errcode = 'P0001'; end if;
    perform app.trash_insert('leads', ti.data->'leads');
    if ti.data ? 'tasks' then
      select coalesce(array_agg((y->>'id')::uuid), '{}') into own from jsonb_array_elements(ti.data->'tasks') y;
      if ti.kind = 'task' and exists (select 1 from public.trash_items l where l.kind = 'lead' and l.entity_id in (select y->>'lead_id' from jsonb_array_elements(ti.data->'tasks') y)) then
        raise exception 'The lead of “%” is in Trash too. Restore the lead first.', ti.title using errcode = 'P0001'; end if;
      select id into fallback from public.users where role = 'admin' and is_active and not is_sample order by created_at limit 1;
      rows := '[]';
      for x in select y from jsonb_array_elements(ti.data->'tasks') y loop
        if x->>'lead_id' is not null and not exists (select 1 from public.leads where id = (x->>'lead_id')::uuid) then x := x || '{"lead_id":null}'; end if;
        if x->>'parent_id' is not null and not (x->>'parent_id')::uuid = any(own) and not exists (select 1 from public.tasks where id = (x->>'parent_id')::uuid) then x := x || '{"parent_id":null}'; end if;
        if x->>'brain_page_id' is not null and not exists (select 1 from public.brain_pages where id = (x->>'brain_page_id')::uuid) then x := x || '{"brain_page_id":null}'; end if;
        select id into who from public.users where id = (x->>'assignee_id')::uuid and is_active and removed_at is null;
        if who is null then x := x || jsonb_build_object('assignee_id', fallback); end if;
        rows := rows || jsonb_build_array(x);
      end loop;
      perform app.trash_insert('tasks', (select jsonb_agg(y || '{"call_id":null}') from jsonb_array_elements(rows) y));
      perform app.trash_insert('calls', ti.data->'calls');
      update public.tasks t set call_id = c.id from jsonb_array_elements(rows) y join public.calls c on c.id = (y->>'call_id')::uuid where t.id = (y->>'id')::uuid;
    end if;
    perform app.trash_insert('activities', ti.data->'activities');
    perform app.trash_insert('task_comments', ti.data->'task_comments');
    if ti.kind = 'brain_page' and ti.data->'brain_pages'->0->>'source_meeting_id' is not null and not exists (select 1 from public.meetings where id = (ti.data->'brain_pages'->0->>'source_meeting_id')::uuid) then
      ti.data := jsonb_set(ti.data, '{brain_pages,0,source_meeting_id}', 'null'); end if;
    perform app.trash_insert('brain_pages', ti.data->'brain_pages');
    perform app.trash_insert('brain_versions', ti.data->'brain_versions');
    perform app.trash_insert('brain_feedback', ti.data->'brain_feedback');
    perform app.trash_insert('daily_updates', ti.data->'daily_updates');
    perform app.trash_insert('notifications', (select jsonb_agg(y) from jsonb_array_elements(ti.data->'notifications') y where exists (select 1 from public.users where id = (y->>'user_id')::uuid and removed_at is null)));
    if ti.kind = 'lead' then
      update public.meetings set lead_id = ti.entity_id::uuid where lead_id is null and id in (select (jsonb_array_elements_text(ti.data->'meeting_links'))::uuid);
      update public.leads l set owner_id = null where l.id = ti.entity_id::uuid and not exists (select 1 from public.users where id = l.owner_id and is_active and removed_at is null);
    end if;
    update public.founder_calls f set linked_task_id = (y->>'task')::uuid from jsonb_array_elements(coalesce(ti.data->'founder_links', '[]')) y where f.id = (y->>'id')::uuid and f.linked_task_id is null;
    update public.calls c set task_id = (y->>'task')::uuid from jsonb_array_elements(coalesce(ti.data->'call_links', '[]')) y where c.id = (y->>'id')::uuid and c.task_id is null;
    update public.activities a set task_id = (y->>'task')::uuid from jsonb_array_elements(coalesce(ti.data->'activity_links', '[]')) y where a.id = (y->>'id')::bigint;
    if ti.kind = 'brain_page' then
      update public.tasks set brain_page_id = ti.entity_id::uuid where brain_page_id is null and id in (select (jsonb_array_elements_text(ti.data->'task_links'))::uuid);
      update public.brain_questions set answered_page_id = ti.entity_id::uuid where answered_page_id is null and id in (select (jsonb_array_elements_text(ti.data->'question_links'))::uuid);
    end if;
    delete from public.trash_items where id = ti.id;
    perform app.trash_audit('restored', ti);
    if ti.kind = 'lead' then perform app.log(ti.entity_id::uuid, 'edit', 'Lead restored from Trash'); end if;
    perform set_config('crm.trash', '', true);
    n := n + 1;
  end loop;
  return n;
exception when foreign_key_violation then
  raise exception 'This cannot be restored: someone or something it belongs to was removed for good.' using errcode = 'P0001';
end $$;

create function app.trash_drop(t public.trash_items, p_action text) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.file_purge (path) select y->>'file_path' from jsonb_array_elements(coalesce(t.data->'task_comments', '[]')) y where y->>'file_path' is not null on conflict do nothing;
  delete from public.trash_items where id = t.id;
  perform app.trash_audit(p_action, t);
end $$;
create function public.trash_purge(p_ids uuid[], p_confirm text) returns int language plpgsql security definer set search_path = '' as $$
declare t public.trash_items; n int := 0;
begin
  perform app.require_admin();
  if p_confirm is distinct from 'DELETE' then raise exception 'Type DELETE to confirm.' using errcode = 'P0001', hint = 'confirm'; end if;
  for t in select * from public.trash_items where p_ids is null or id = any(p_ids) loop perform app.trash_drop(t, 'deleted_forever'); n := n + 1; end loop;
  return n;
end $$;
create function app.trash_sweep() returns int language plpgsql security definer set search_path = '' as $$
declare t public.trash_items; n int := 0;
begin for t in select * from public.trash_items where expires_at < now() loop perform app.trash_drop(t, 'auto_deleted_after_30_days'); n := n + 1; end loop; return n; end $$;
-- Attached files of permanently deleted tasks: the CRM server removes them from Storage, then confirms here.
create function public.files_to_purge(p_done text[] default null) returns setof text language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_done is not null then delete from app.file_purge where path = any(p_done); end if;
  return query select path from app.file_purge order by added_at limit 100;
end $$;
do $$ begin
  execute $p$create policy "admin removes files of deleted tasks" on storage.objects for delete to authenticated using (bucket_id = 'attachments' and app.is_admin())$p$;
  execute $p$create policy "admin sees files of deleted tasks" on storage.objects for select to authenticated using (bucket_id = 'attachments' and app.is_admin())$p$;
exception when others then raise notice 'Storage not set up here (%)', sqlerrm; end $$;

-- One tap: every sample/test record, counted first, moved to Trash. Real records are never matched.
create function public.admin_sample_preview() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin();
  return jsonb_build_object('leads', (select count(*) from public.leads where is_sample), 'tasks', (select count(*) from public.tasks where is_sample), 'calls', (select count(*) from public.calls where is_sample),
    'notifications', (select count(*) from public.notifications where is_sample), 'brain_pages', (select count(*) from public.brain_pages where is_sample), 'daily_updates', (select count(*) from public.daily_updates where is_sample));
end $$;
create function public.admin_sample_delete() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; c jsonb; ids bigint[];
begin
  perform app.require_admin();
  c := public.admin_sample_preview();
  perform set_config('crm.trash', '1', true);
  for r in select id from public.leads where is_sample loop perform app.trash_one('lead', r.id::text); end loop;
  for r in select id from public.tasks where is_sample loop perform app.trash_one('task', r.id::text); end loop;
  for r in select id from public.brain_pages where is_sample loop perform app.trash_one('brain_page', r.id::text); end loop;
  for r in select id from public.daily_updates where is_sample loop perform app.trash_one('daily_update', r.id::text); end loop;
  perform set_config('crm.trash', '', true);
  select coalesce(array_agg(id), '{}') into ids from public.notifications where is_sample;
  perform app.trash_notifications(ids, true);
  return c;
end $$;
alter function public.admin_sample_leads(boolean) set schema app;
create function public.admin_sample_leads(p_add boolean) returns int language plpgsql security definer set search_path = '' as $$
begin
  if p_add then return app.admin_sample_leads(true); end if;
  return (public.admin_sample_delete()->>'leads')::int;       -- goes to Trash now, never a silent hard delete
end $$;
do $$ begin perform cron.schedule('naukrisala-trash-sweep', '40 21 * * *', 'select app.trash_sweep()');
exception when others then raise notice 'pg_cron not available here: %', sqlerrm; end $$;

---------------------------------------------------------------- Team progress, Departments, People: Admin and Manager only. Members get their own rows.
alter function public.team_progress(date, date) set schema app; alter function app.team_progress(date, date) rename to team_progress_all;
create function public.team_progress(p_from date default null, p_to date default null)
returns table (id uuid, full_name text, role public.user_role, title text, departments text[], managers uuid[], is_away boolean, last_active timestamptz,
  due int, due_so_far int, done_of_due int, done int, overdue int, overdue_24 int, blocked int, blocked_24 int, in_progress int, not_started int, open_tasks int, workload int,
  update_today boolean, update_late boolean, update_missing boolean, streak int, calls int, connected int, demos int, pct int, rag text, rag_reason text)
language sql stable security definer set search_path = '' as $$ select t.* from app.team_progress_all(p_from, p_to) t where app.is_boss() or app.is_system() or t.id = auth.uid() $$;

alter function public.team_board(text, uuid, int) set schema app; alter function app.team_board(text, uuid, int) rename to team_board_all;
create function public.team_board(p_department text default null, p_person uuid default null, p_days int default 14)
returns table (id uuid, title text, status public.task_status, priority text, due_at timestamptz, assignee_id uuid, assignee_name text,
  department_id text, progress_percent int, updated_at timestamptz, completed_at timestamptz, block_reason text, full_access boolean)
language sql stable security definer set search_path = '' as $$
  select t.* from app.team_board_all(p_department, p_person, p_days) t
  where app.is_admin() or t.full_access or (app.is_boss() and (t.department_id is distinct from 'finance' or app.finance_ok())) or (not app.is_boss() and t.department_id is not null and app.in_dept(t.department_id))
$$;
alter function public.person_card(uuid) set schema app; alter function app.person_card(uuid) rename to person_card_all;
create function public.person_card(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as
$$ select case when app.is_boss() or p_id = auth.uid() then app.person_card_all(p_id) end $$;
alter function public.update_calendar(uuid, int) set schema app; alter function app.update_calendar(uuid, int) rename to update_calendar_all;
create function public.update_calendar(p_user uuid, p_days int default 28) returns table (day date, state text) language sql stable security definer set search_path = '' as
$$ select t.* from app.update_calendar_all(p_user, p_days) t where app.is_boss() or p_user = auth.uid() $$;
alter function public.department_kpis(text, date, date, uuid) set schema app; alter function app.department_kpis(text, date, date, uuid) rename to department_kpis_all;
create function public.department_kpis(p_dept text, p_from date default null, p_to date default null, p_user uuid default null)
returns table (id bigint, department_id text, name text, unit text, source text, daily_target numeric, weekly_target numeric, value numeric) language sql stable security definer set search_path = '' as $$
  select t.* from app.department_kpis_all(p_dept, p_from, p_to, p_user) t
  where (t.department_id <> 'finance' or app.finance_ok()) and (app.is_boss() or (app.in_dept(t.department_id) and (p_user is null or p_user = auth.uid())))
$$;
alter function public.goals_list(uuid, text, boolean) set schema app; alter function app.goals_list(uuid, text, boolean) rename to goals_list_all;
create function public.goals_list(p_user uuid default null, p_department text default null, p_current boolean default true)
returns table (id uuid, title text, user_id uuid, department_id text, kpi_id bigint, kpi_name text, unit text, target numeric, actual numeric, pct int,
  period_start date, period_end date, proof_link text, manual boolean, can_edit boolean) language sql stable security definer set search_path = '' as $$
  select t.* from app.goals_list_all(p_user, p_department, p_current) t
  where (t.department_id is distinct from 'finance' or app.finance_ok()) and (app.is_boss() or t.user_id = auth.uid() or (t.department_id is not null and app.in_dept(t.department_id)))
$$;
-- Members keep a plain name list (needed to give a task, @mention or invite to a meeting). Titles, departments and structure are for Admin and Manager.
create or replace function public.team_directory() returns table (id uuid, full_name text, role public.user_role, title text, departments text[])
language sql stable security definer set search_path = '' as $$
  select u.id, u.full_name, u.role, case when app.is_boss() or u.id = auth.uid() then u.title end,
    case when app.is_boss() or u.id = auth.uid() then (select coalesce(array_agg(department_id order by department_id), '{}') from public.user_departments where user_id = u.id) else '{}'::text[] end
  from public.users u where app.is_active_user() and u.is_active and u.removed_at is null and (not u.is_sample or app.is_admin() or u.id = auth.uid())
  order by case u.role when 'admin' then 0 when 'manager' then 1 else 2 end, u.full_name
$$;
-- Section names for Brain (everyone reads Brain).
create function public.brain_section_names() returns table (id text, name text, short text, colour text, sort int) language sql stable security definer set search_path = '' as
$$ select d.id, d.name, d.short, d.colour, d.sort from public.departments d where app.is_active_user() order by d.sort $$;

drop policy "team reads departments" on public.departments;
create policy "bosses all, members own department" on public.departments for select to authenticated using (app.is_active_user() and (app.is_boss() or app.in_dept(id)));
drop policy "team reads department members" on public.user_departments;
create policy "bosses all, members own rows" on public.user_departments for select to authenticated using (app.is_active_user() and (app.is_boss() or user_id = auth.uid()));
drop policy "team reads reporting lines" on public.reporting_lines;
create policy "bosses all, members own lines" on public.reporting_lines for select to authenticated using (app.is_active_user() and (app.is_boss() or user_id = auth.uid()));
drop policy "team reads planned roles" on public.org_placeholders;
create policy "bosses read planned roles" on public.org_placeholders for select to authenticated using (app.is_boss());
drop policy "team feed" on public.activity_events;
create policy "bosses all, members own activity" on public.activity_events for select to authenticated using (app.is_active_user() and (
  app.is_admin() or actor_id = auth.uid() or person_id = auth.uid()
  or (app.is_boss() and (department_id is distinct from 'finance' or app.finance_ok()) and (not is_private or (entity_type = 'task' and app.can_see_task(entity_id::uuid))))));
drop policy "team reads announcements" on public.announcements;
create policy "announcements for me" on public.announcements for select to authenticated using (app.is_active_user() and (department_id is null or app.is_boss() or author_id = auth.uid() or app.in_dept(department_id)));

-- Department number definitions were readable and writable with the public key. Now only through the checked functions.
alter table public.kpi_definitions enable row level security;
revoke all on public.kpi_definitions from anon, authenticated;

---------------------------------------------------------------- call comments
-- Comment is needed for four outcomes, optional for the rest.
create function app.comment_check(o public.call_outcome, p text) returns void language plpgsql immutable set search_path = '' as $$
begin
  if char_length(coalesce(p, '')) > 1000 then raise exception 'Keep the comment under 1,000 characters.' using errcode = 'P0001', hint = 'note'; end if;
  if nullif(btrim(p), '') is not null then return; end if;
  case o when 'call_later' then raise exception 'Add a comment: why call later, and what to say next time.' using errcode = 'P0001', hint = 'note';
    when 'not_interested' then raise exception 'Add a comment: what did they say?' using errcode = 'P0001', hint = 'note';
    when 'already_enrolled' then raise exception 'Add a comment: where did they enrol, if you know?' using errcode = 'P0001', hint = 'note';
    when 'converted' then raise exception 'Add a comment: amount paid or the next step.' using errcode = 'P0001', hint = 'note';
    else null; end case;
end $$;
create or replace function public.call_log(p_lead uuid, p_outcome public.call_outcome, p_duration int, p_note text, p_next timestamptz,
  p_stage public.lead_stage default null, p_reason text default null, p_demo_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leads := app.lead_check(p_lead); cid uuid; tid uuid; label text; stg public.lead_stage; noans int; rules jsonb;
begin
  if p_outcome in ('call_later','no_answer','busy') and p_next is null then raise exception 'Pick when to call back.' using errcode = 'P0001', hint = 'next'; end if;
  if p_outcome = 'demo_booked' and p_demo_at is null then raise exception 'Pick the demo date and time.' using errcode = 'P0001', hint = 'demo'; end if;
  if p_outcome = 'not_interested' and nullif(btrim(p_reason), '') is null then raise exception 'Choose a reason.' using errcode = 'P0001', hint = 'reason'; end if;
  perform app.comment_check(p_outcome, p_note);
  label := initcap(replace(p_outcome::text, '_', ' '));
  insert into public.calls (lead_id, caller_id, outcome, duration_s, note, next_follow_up_at)
  values (p_lead, auth.uid(), p_outcome, greatest(coalesce(p_duration, 0), 0), nullif(btrim(p_note), ''), p_next) returning id into cid;
  if p_next is not null then
    insert into public.tasks (title, type, lead_id, call_id, assignee_id, assigner_id, due_at, is_auto)
    values ('Call back ' || l.full_name, 'Call Follow-up', p_lead, cid, coalesce(l.owner_id, auth.uid()), auth.uid(), p_next, true) returning id into tid;
    update public.calls set task_id = tid where id = cid;
  end if;
  if p_demo_at is not null then
    insert into public.tasks (title, type, lead_id, call_id, assignee_id, assigner_id, due_at, is_auto)
    values ('Demo reminder: ' || l.full_name, 'Demo Reminder', p_lead, cid, coalesce(l.owner_id, auth.uid()), auth.uid(), p_demo_at - interval '1 day', true),
           ('Demo in 2 hours: ' || l.full_name, 'Demo Reminder', p_lead, cid, coalesce(l.owner_id, auth.uid()), auth.uid(), p_demo_at - interval '2 hours', true);
  end if;
  stg := coalesce(p_stage, case p_outcome when 'interested' then 'interested' when 'demo_booked' then 'demo_booked' when 'converted' then 'enrolled'
    when 'not_interested' then 'not_interested' when 'wrong_number' then 'wrong_number' when 'already_enrolled' then 'lost' when 'connected' then
      case when l.stage in ('new','assigned','attempting') then 'connected' else l.stage end
    else case when l.stage in ('new','assigned') then 'attempting' else l.stage end end::public.lead_stage);
  update public.leads set attempts = attempts + 1, last_contacted_at = now(), next_follow_up_at = case when stg in ('enrolled','lost','not_interested','wrong_number') then null else p_next end,
    demo_at = coalesce(p_demo_at, demo_at), updated_at = now(), owner_id = coalesce(owner_id, auth.uid()) where id = p_lead;
  perform app.log(p_lead, 'call', label || case when p_duration > 0 then ' · ' || (p_duration / 60) || 'm ' || (p_duration % 60) || 's' else '' end
    || coalesce(': ' || nullif(btrim(p_note), ''), ''), jsonb_build_object('call_id', cid, 'outcome', p_outcome, 'task_id', tid));
  if p_demo_at is not null then perform app.log(p_lead, 'demo', 'Free demo booked for ' || to_char(p_demo_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM')); end if;
  if tid is not null then perform app.log(p_lead, 'task', 'Follow-up set for ' || to_char(p_next at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM'), jsonb_build_object('task_id', tid)); end if;
  -- Close older open follow-ups for this lead: this call is the follow-up.
  update public.tasks set status = 'completed', completed_at = now() where lead_id = p_lead and type = 'Call Follow-up' and status in ('todo','in_progress') and id is distinct from tid and due_at <= now() + interval '12 hours';
  if stg <> l.stage then perform public.lead_set_stage(p_lead, stg, coalesce(p_reason, case when p_outcome = 'already_enrolled' then 'Already enrolled elsewhere' end)); end if;
  -- Too many no-answers: put on hold and tell the manager.
  rules := (select value from public.app_settings where key = 'retry_rules');
  select count(*) into noans from public.calls where lead_id = p_lead and outcome in ('no_answer','switched_off','busy');
  if p_outcome in ('no_answer','switched_off','busy') and noans >= coalesce((rules->>'no_answer_limit')::int, 8) and stg not in ('on_hold') then
    perform public.lead_set_stage(p_lead, 'on_hold');
    perform app.log(p_lead, 'stage', 'Put on hold after ' || noans || ' unanswered calls');
  end if;
  return jsonb_build_object('call_id', cid, 'task_id', tid, 'stage', stg);
end $$;


create function public.call_comment_edit(p_call uuid, p_text text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.calls; t text := nullif(btrim(p_text), '');
begin
  select * into c from public.calls where id = p_call;
  if c.id is null or c.caller_id is distinct from auth.uid() then raise exception 'You can edit only your own comments.' using errcode = '42501'; end if;
  if c.created_at < now() - interval '24 hours' then raise exception 'Comments can be edited for 24 hours after the call.' using errcode = 'P0001', hint = 'note'; end if;
  perform app.comment_check(c.outcome, t);
  perform set_config('crm.comment', '1', true);
  update public.calls set note = t, comment_edited_at = now() where id = p_call;
  update public.activities set summary = initcap(replace(c.outcome::text, '_', ' ')) || case when c.duration_s > 0 then ' · ' || (c.duration_s / 60) || 'm ' || (c.duration_s % 60) || 's' else '' end || coalesce(': ' || t, ''),
    meta = meta || '{"edited":true}' where lead_id = c.lead_id and kind = 'call' and meta->>'call_id' = p_call::text;
  perform set_config('crm.comment', '', true);
end $$;
create function public.lead_comment_search(p_q text) returns table (lead_id uuid, note text) language sql stable security definer set search_path = '' as $$
  select distinct on (c.lead_id) c.lead_id, c.note from public.calls c join public.leads l on l.id = c.lead_id
  where char_length(btrim(p_q)) >= 3 and c.note ilike '%' || replace(replace(btrim(p_q), '%', ''), '_', '') || '%' and app.can_see_lead(l.owner_id, l.id) order by c.lead_id, c.created_at desc limit 300
$$;

---------------------------------------------------------------- Brain chat. The AI key lives only in the server's environment, never here.
insert into public.app_settings (key, value) values ('brain_ai', '{"enabled":true,"model":"openai/gpt-oss-120b","daily_cap":15,"monthly_cap_inr":1000,"usd_inr":95}') on conflict (key) do nothing;
create table app.ai_state (month text primary key, alerted_80 boolean not null default false, alerted_100 boolean not null default false);
create table public.brain_chats (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users on delete cascade, title text not null,
  task_id uuid, lead_id uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index brain_chats_user_idx on public.brain_chats (user_id, updated_at desc);
create table public.brain_messages (
  id bigint generated always as identity primary key, chat_id uuid not null references public.brain_chats on delete cascade,
  role text not null check (role in ('user','assistant')), content text not null, mode text not null default 'ai' check (mode in ('ai','search')), notice text,
  citations jsonb not null default '[]', proposals jsonb not null default '[]', model text, tokens_in int not null default 0, tokens_out int not null default 0, cache_read int not null default 0, cache_write int not null default 0,
  cost_usd numeric(12,6) not null default 0, feedback smallint check (feedback in (-1, 1)), created_at timestamptz not null default now());
create index brain_messages_chat_idx on public.brain_messages (chat_id, id);
create table public.ai_usage_daily (user_id uuid not null references public.users on delete cascade, day date not null, messages int not null default 0,
  tokens_in bigint not null default 0, tokens_out bigint not null default 0, cost_usd numeric(12,6) not null default 0, primary key (user_id, day));
alter table public.brain_chats enable row level security; alter table public.brain_messages enable row level security; alter table public.ai_usage_daily enable row level security;
revoke all on public.brain_chats, public.brain_messages, public.ai_usage_daily from anon, authenticated;
grant select on public.brain_chats, public.brain_messages, public.ai_usage_daily to authenticated;
create policy "own chats, Admin for audit" on public.brain_chats for select to authenticated using (app.is_active_user() and (user_id = auth.uid() or app.is_admin()));
create policy "own messages, Admin for audit" on public.brain_messages for select to authenticated using (exists (select 1 from public.brain_chats c where c.id = chat_id));
create policy "own usage, Admin all" on public.ai_usage_daily for select to authenticated using (app.is_active_user() and (user_id = auth.uid() or app.is_admin()));

create function app.ai_settings() returns jsonb language sql stable security definer set search_path = '' as $$ select value from public.app_settings where key = 'brain_ai' $$;
create function app.ai_month_usd() returns numeric language sql stable security definer set search_path = '' as
$$ select coalesce(sum(cost_usd), 0) from public.ai_usage_daily where day >= date_trunc('month', app.today_ist())::date $$;
-- p_secret is derived by the server from the API key. Only its hash is stored, so nobody can fake usage or skip the caps through the API.
create function app.ai_ok(p_secret text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from app.secrets where key = 'ai_server' and hash = encode(extensions.digest(coalesce(p_secret, ''), 'sha256'), 'hex')) $$;
create function public.ai_connect(p_secret text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if char_length(coalesce(p_secret, '')) < 32 then raise exception 'No API key on the server yet.' using errcode = 'P0001'; end if;
  insert into app.secrets (key, hash) values ('ai_server', encode(extensions.digest(p_secret, 'sha256'), 'hex')) on conflict (key) do update set hash = excluded.hash;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'brain_ai_connected', 'setting', 'brain_ai', 'Brain AI');
end $$;
create function public.ai_status(p_secret text default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.is_active_user() then jsonb_build_object('enabled', (s->>'enabled')::boolean, 'connected', app.ai_ok(p_secret), 'model', s->>'model', 'daily_cap', (s->>'daily_cap')::int,
    'used_today', coalesce((select messages from public.ai_usage_daily where user_id = auth.uid() and day = app.today_ist()), 0), 'over_cap', app.ai_month_usd() * (s->>'usd_inr')::numeric >= (s->>'monthly_cap_inr')::numeric) end
  from (select app.ai_settings() s) x
$$;
create function public.ai_settings_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p->>'model' not in ('openai/gpt-oss-120b','openai/gpt-oss-20b','qwen/qwen3.8-27b','claude-haiku-5-5','claude-sonnet-5-6') then raise exception 'Pick a model from the list.' using errcode = 'P0001', hint = 'model'; end if;
  if coalesce((p->>'daily_cap')::int, 0) not between 1 and 500 then raise exception 'Daily messages per person: 1 to 500.' using errcode = 'P0001', hint = 'daily_cap'; end if;
  if coalesce((p->>'monthly_cap_inr')::int, -1) not between 0 and 100000 then raise exception 'Monthly cap: ₹0 to ₹1,00,000.' using errcode = 'P0001', hint = 'monthly_cap_inr'; end if;
  if coalesce((p->>'usd_inr')::numeric, 0) not between 50 and 200 then raise exception 'Rupees per dollar should be between 50 and 200.' using errcode = 'P0001', hint = 'usd_inr'; end if;
  update public.app_settings set value = jsonb_build_object('enabled', coalesce((p->>'enabled')::boolean, true), 'model', p->>'model', 'daily_cap', (p->>'daily_cap')::int, 'monthly_cap_inr', (p->>'monthly_cap_inr')::int, 'usd_inr', (p->>'usd_inr')::numeric), updated_at = now() where key = 'brain_ai';
  update app.ai_state set alerted_80 = false, alerted_100 = false where month = to_char(app.today_ist(), 'YYYY-MM');
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes) values (auth.uid(), app.actor_name(), 'brain_ai_settings', 'setting', 'brain_ai', 'Brain AI', p);
end $$;
create function app.ai_alerts(p_hit boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare s jsonb := app.ai_settings(); m text := to_char(app.today_ist(), 'YYYY-MM'); inr numeric := app.ai_month_usd() * (s->>'usd_inr')::numeric; cap numeric := (s->>'monthly_cap_inr')::numeric; st app.ai_state; u record; t text; lvl int;
begin
  insert into app.ai_state (month) values (m) on conflict do nothing;
  select * into st from app.ai_state where month = m for update;
  if (p_hit or inr >= cap) and not st.alerted_100 then lvl := 100; update app.ai_state set alerted_80 = true, alerted_100 = true where month = m;
  elsif cap > 0 and inr >= cap * 0.8 and not st.alerted_80 then lvl := 80; update app.ai_state set alerted_80 = true where month = m; else return; end if;
  t := case lvl when 100 then 'Brain AI reached this month''s cap (₹' || cap || ')' else 'Brain AI has used 80% of this month''s ₹' || cap || ' cap' end;
  for u in select id from public.users where role = 'admin' and is_active and removed_at is null loop
    perform app.notify_any(u.id, 'ai_cap', t, case lvl when 100 then 'Brain now shows search results only. Raise the cap or wait for next month.' else 'Spent so far: about ₹' || round(inr) || '.' end, '/settings/brain-ai');
  end loop;
end $$;

create function app.brain_chat_open(p_chat uuid, p_q text, p_task uuid, p_lead uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.brain_chats;
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_q, ''))) not between 2 and 2000 then raise exception 'Type a question (up to 2,000 characters).' using errcode = 'P0001', hint = 'q'; end if;
  if p_chat is not null then
    select * into c from public.brain_chats where id = p_chat and user_id = auth.uid();
    if c.id is null then raise exception 'Chat not found.' using errcode = 'P0001'; end if;
    update public.brain_chats set updated_at = now() where id = c.id; return c.id;
  end if;
  if p_task is not null and not app.can_see_task(p_task) then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  if p_lead is not null then perform app.lead_check(p_lead); end if;
  insert into public.brain_chats (user_id, title, task_id, lead_id) values (auth.uid(), left(btrim(p_q), 80), p_task, p_lead) returning * into c;
  return c.id;
end $$;
-- Checks every cap and reserves the highest possible cost of this answer BEFORE the API is called, so parallel questions cannot overshoot the cap.
create function public.ai_begin(p_secret text, p_chat uuid, p_q text, p_task uuid, p_lead uuid, p_reserve numeric) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s jsonb := app.ai_settings(); used int; cid uuid;
begin
  if not app.ai_ok(p_secret) then return jsonb_build_object('ok', false, 'reason', 'not_connected'); end if;
  if not (s->>'enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  perform pg_advisory_xact_lock(727301);
  select messages into used from public.ai_usage_daily where user_id = auth.uid() and day = app.today_ist();
  if coalesce(used, 0) >= (s->>'daily_cap')::int then return jsonb_build_object('ok', false, 'reason', 'daily_cap', 'cap', (s->>'daily_cap')::int); end if;
  if (app.ai_month_usd() + greatest(p_reserve, 0)) * (s->>'usd_inr')::numeric > (s->>'monthly_cap_inr')::numeric then perform app.ai_alerts(true); return jsonb_build_object('ok', false, 'reason', 'monthly_cap'); end if;
  cid := app.brain_chat_open(p_chat, p_q, p_task, p_lead);
  insert into public.brain_messages (chat_id, role, content) values (cid, 'user', btrim(p_q));
  insert into public.ai_usage_daily (user_id, day, messages, cost_usd) values (auth.uid(), app.today_ist(), 1, greatest(p_reserve, 0))
  on conflict (user_id, day) do update set messages = ai_usage_daily.messages + 1, cost_usd = ai_usage_daily.cost_usd + excluded.cost_usd;
  return jsonb_build_object('ok', true, 'chat', cid, 'day', app.today_ist());
end $$;
create function public.ai_finish(p_secret text, p_chat uuid, p_day date, p_reserve numeric, p jsonb) returns bigint language plpgsql security definer set search_path = '' as $$
declare mid bigint; ti int := coalesce((p->>'tokens_in')::int, 0) + coalesce((p->>'cache_read')::int, 0) + coalesce((p->>'cache_write')::int, 0);
begin
  if not app.ai_ok(p_secret) or not exists (select 1 from public.brain_chats where id = p_chat and user_id = auth.uid()) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  update public.ai_usage_daily set cost_usd = greatest(0, cost_usd - greatest(p_reserve, 0) + coalesce((p->>'cost_usd')::numeric, 0)), tokens_in = tokens_in + ti, tokens_out = tokens_out + coalesce((p->>'tokens_out')::int, 0),
    messages = case when p->>'content' is null then greatest(0, messages - 1) else messages end where user_id = auth.uid() and day = p_day;
  if p->>'content' is not null then
    insert into public.brain_messages (chat_id, role, content, notice, citations, proposals, model, tokens_in, tokens_out, cache_read, cache_write, cost_usd)
    values (p_chat, 'assistant', p->>'content', p->>'notice', coalesce(p->'citations', '[]'), coalesce(p->'proposals', '[]'), p->>'model', coalesce((p->>'tokens_in')::int, 0), coalesce((p->>'tokens_out')::int, 0),
      coalesce((p->>'cache_read')::int, 0), coalesce((p->>'cache_write')::int, 0), coalesce((p->>'cost_usd')::numeric, 0)) returning id into mid;
  end if;
  perform app.ai_alerts();
  return mid;
end $$;
-- No key, cap reached or API down: the same chat answers with the best matching Brain pages and says so.
create function public.brain_chat_search(p_chat uuid, p_q text, p_task uuid, p_lead uuid, p_reason text, p_saved boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid := app.brain_chat_open(p_chat, p_q, p_task, p_lead); hits jsonb; mid bigint; note text; s jsonb := app.ai_settings();
begin
  if not p_saved then insert into public.brain_messages (chat_id, role, content, mode) values (cid, 'user', btrim(p_q), 'search'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('kind', 'brain', 'id', h.id, 'title', h.title, 'snippet', replace(replace(h.snippet, '[[', ''), ']]', ''))), '[]') into hits from public.brain_search(p_q, null, 5, true) h;
  note := case p_reason when 'daily_cap' then 'You have used today''s ' || (s->>'daily_cap') || ' AI messages. Until tomorrow Brain shows search results.'
    when 'monthly_cap' then 'The team''s monthly AI budget is used up, so Brain is in search-only mode. Admin has been told.'
    when 'free_limit' then 'The free AI limit is used up for now, so here are search results. Try again in a few minutes. If it stays like this, the daily limit is over until tomorrow.'
    when 'api_down' then 'The AI did not respond just now, so here are search results. Try again in a minute.'
    when 'off' then 'Admin has switched AI answers off. Brain is in search-only mode.'
    else 'AI answers are not connected yet, so Brain is in search-only mode.' || case when app.is_admin() then ' Set it up in Settings → Brain AI.' else ' Admin can connect them in Settings.' end end;
  insert into public.brain_messages (chat_id, role, content, mode, notice, citations) values (cid, 'assistant',
    case when jsonb_array_length(hits) > 0 then 'These Brain pages match your question best:' else 'No Brain page matches this yet. Your question is logged, so Admin or Tanisha can add a page for it.' end, 'search', note, hits) returning id into mid;
  if jsonb_array_length(hits) = 0 then insert into public.brain_questions (question, asked_by, asked_by_name, status) values (left(btrim(p_q), 500), auth.uid(), app.actor_name(), 'no_answer'); end if;
  return jsonb_build_object('chat', cid, 'id', mid);
exception when check_violation then return jsonb_build_object('chat', cid, 'id', mid);
end $$;
create function public.brain_message_mark(p_id bigint, p_feedback int default null, p_done int default null) returns void language plpgsql security definer set search_path = '' as $$
declare m public.brain_messages; q text;
begin
  select b.* into m from public.brain_messages b join public.brain_chats c on c.id = b.chat_id where b.id = p_id and c.user_id = auth.uid() and b.role = 'assistant';
  if m.id is null then raise exception 'Message not found.' using errcode = 'P0001'; end if;
  if p_done is not null and p_done between 0 and jsonb_array_length(m.proposals) - 1 then update public.brain_messages set proposals = jsonb_set(proposals, array[p_done::text, 'done'], 'true') where id = p_id; end if;
  if p_feedback in (-1, 1) then
    update public.brain_messages set feedback = p_feedback where id = p_id;
    if p_feedback = -1 and m.feedback is distinct from -1::smallint then
      select left(content, 500) into q from public.brain_messages where chat_id = m.chat_id and role = 'user' and id < p_id order by id desc limit 1;
      if char_length(q) >= 3 then insert into public.brain_questions (question, asked_by, asked_by_name, status) values (q, auth.uid(), app.actor_name(), 'no_answer'); end if;
    end if;
  end if;
end $$;
-- Tasks and leads this person may see whose name appears in the question.
create function public.ai_context_match(p_q text) returns jsonb language sql stable security definer set search_path = '' as $$
  with w as (select distinct x from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(p_q, ''), '[^[:alnum:]\s]+', ' ', 'g')), '\s+')) x
    where char_length(x) >= 4 and x not in ('what','this','that','with','from','have','lead','leads','task','tasks','demo','call','calls','sample','draft','whatsapp','follow','explain','about','todays','today','please','make','blocked','which','brain','message','should','would','tell','give','need','help','fees','course'))
  select jsonb_build_object(
    'leads', (select coalesce(jsonb_agg(id), '[]') from (select l.id from public.leads l where app.can_see_lead(l.owner_id, l.id) and exists (select 1 from w where w.x = any(regexp_split_to_array(lower(regexp_replace(l.full_name, '[^[:alnum:]\s]+', ' ', 'g')), '\s+'))) order by l.updated_at desc limit 3) a),
    'tasks', (select coalesce(jsonb_agg(id), '[]') from (select t.id from public.tasks t where app.can_see_task(t.id) and t.status <> 'cancelled' and (select count(*) from w where w.x = any(regexp_split_to_array(lower(t.title), '\s+'))) >= 2 order by t.updated_at desc limit 3) b))
$$;
create function public.ai_usage_report() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s jsonb := app.ai_settings(); f date := date_trunc('month', app.today_ist())::date; r numeric := (s->>'usd_inr')::numeric;
begin
  perform app.require_admin();
  return jsonb_build_object('settings', s, 'has_server_hash', exists (select 1 from app.secrets where key = 'ai_server'),
    'month_inr', round(app.ai_month_usd() * r, 2), 'messages', (select coalesce(sum(messages), 0) from public.ai_usage_daily where day >= f), 'tokens', (select coalesce(sum(tokens_in + tokens_out), 0) from public.ai_usage_daily where day >= f),
    'people', (select coalesce(jsonb_agg(x order by x.inr desc), '[]') from (select u.full_name as name, (select string_agg(d.short, ', ') from public.user_departments ud join public.departments d on d.id = ud.department_id where ud.user_id = u.id) as dept,
      sum(a.messages) as messages, sum(a.tokens_in + a.tokens_out) as tokens, round(sum(a.cost_usd) * r, 2) as inr from public.ai_usage_daily a join public.users u on u.id = a.user_id where a.day >= f group by u.id, u.full_name) x),
    'departments', (select coalesce(jsonb_agg(x order by x.inr desc), '[]') from (select coalesce(d.short, 'No department') as name, sum(a.messages) as messages, round(sum(a.cost_usd) * r, 2) as inr from public.ai_usage_daily a
      left join lateral (select department_id from public.user_departments where user_id = a.user_id order by department_id limit 1) ud on true left join public.departments d on d.id = ud.department_id where a.day >= f group by d.short) x),
    'recent', (select coalesce(jsonb_agg(x), '[]') from (select c.id, c.title, u.full_name as name, c.updated_at, (select count(*) from public.brain_messages m where m.chat_id = c.id and role = 'user') as questions,
      (select count(*) from public.brain_messages m where m.chat_id = c.id and feedback = -1) as down from public.brain_chats c join public.users u on u.id = c.user_id order by c.updated_at desc limit 30) x));
end $$;
update public.app_settings set value = jsonb_set(value, '{events}', coalesce(value->'events', '{}') || '{"ai_cap":true}') where key = 'whatsapp';

---------------------------------------------------------------- grants
revoke execute on all functions in schema app from public;
revoke execute on function app.admin_sample_leads(boolean), app.team_progress_all(date, date), app.team_board_all(text, uuid, int), app.person_card_all(uuid), app.update_calendar_all(uuid, int),
  app.department_kpis_all(text, date, date, uuid), app.goals_list_all(uuid, text, boolean) from authenticated;
grant execute on function app.is_boss(), app.finance_ok() to authenticated;
do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in (
    'trash_preview','trash_delete','notifications_delete','trash_list','trash_restore','trash_purge','files_to_purge','admin_sample_preview','admin_sample_delete','admin_sample_leads','team_progress','team_board','person_card',
    'update_calendar','department_kpis','goals_list','team_directory','brain_section_names','call_log','call_comment_edit','lead_comment_search','ai_connect','ai_status','ai_settings_save','ai_begin','ai_finish','brain_chat_search',
    'brain_message_mark','ai_context_match','ai_usage_report') loop
    execute format('revoke execute on function %s from public, anon', f); execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
