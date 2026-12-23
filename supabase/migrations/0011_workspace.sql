-- NaukriSala CRM v2: the whole team's workspace.
-- Departments, dual reporting, team-wide transparency (titles and counts, never lead contacts or private work),
-- comments/attachments/progress on tasks, activity feed, announcements, people progress with RAG, goals and KPIs,
-- Brain (knowledge base with versions and Ask Brain), and "Schedule a call with Abhigyan".
-- Roles stay three: Admin, Manager, Member (stored as 'caller').

create extension if not exists btree_gist with schema extensions;

---------------------------------------------------------------- people: job title, away, onboarding
alter table public.users
  add column title text check (title is null or char_length(btrim(title)) between 2 and 80),
  add column away_from date, add column away_until date,
  add column onboarded_at timestamptz;

---------------------------------------------------------------- departments
create table public.departments (
  id text primary key check (id ~ '^[a-z_]{2,30}$'),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  short text not null check (char_length(btrim(short)) between 2 and 24),
  description text,
  lead_user_id uuid references public.users on delete set null,
  colour text not null default '#3252A4' check (colour ~ '^#[0-9A-Fa-f]{6}$'),
  icon text not null default 'folder',
  status text not null default 'active' check (status in ('active','planned','tbc')),
  is_private_default boolean not null default false,
  sort int not null default 50,
  created_at timestamptz not null default now()
);
insert into public.departments (id, name, short, description, colour, icon, status, is_private_default, sort) values
  ('comms_ops', 'Communications & Operations', 'Comms & Ops', 'Team coordination, daily operations, schedules and communication.', '#3252A4', 'megaphone', 'active', false, 10),
  ('calling', 'Calling & Admissions', 'Calling', 'Enquiries, demo bookings, follow-ups and admissions.', '#0F766E', 'phone', 'active', false, 20),
  ('hr', 'HR & Onboarding', 'HR', 'Internal HR, recruitment and staff onboarding.', '#9D174D', 'user-plus', 'active', false, 30),
  ('marketing', 'Marketing, Product & Development', 'Marketing', 'Marketing, product strategy and development.', '#6D28D9', 'rocket', 'active', false, 40),
  ('social', 'Social Media, Design & Video', 'Social', 'Social media, design, video and publishing.', '#C2410C', 'clapperboard', 'active', false, 50),
  ('student_success', 'Operations & Student Success', 'Student Success', 'Batch operations and student support.', '#166534', 'life-buoy', 'active', false, 60),
  ('academic', 'Tutor & Academic', 'Academic', 'Academic quality, curriculum and class delivery.', '#1E40AF', 'graduation-cap', 'active', false, 70),
  ('finance', 'Finance & Accounts', 'Finance', 'Fees, payments and accounts. Private by default.', '#7C4A03', 'wallet', 'active', true, 80),
  ('placement', 'Placement', 'Placement', 'Employer outreach, interview referrals and offer verification. Owner to be confirmed.', '#475569', 'briefcase', 'tbc', false, 90);

create table public.user_departments (
  user_id uuid not null references public.users on delete cascade,
  department_id text not null references public.departments on update cascade on delete cascade,
  can_publish boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, department_id)
);
create index user_departments_dept_idx on public.user_departments (department_id);

---------------------------------------------------------------- reporting lines (primary line mirrors users.manager_id; extra rows = dual or dotted)
create table public.reporting_lines (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users on delete cascade,
  manager_id uuid not null references public.users on delete cascade,
  line_type text not null default 'solid' check (line_type in ('solid','dotted')),
  is_primary boolean not null default false,
  effective_from date not null default (now() at time zone 'Asia/Kolkata')::date,
  created_at timestamptz not null default now(),
  unique (user_id, manager_id),
  check (user_id <> manager_id)
);
create index reporting_lines_manager_idx on public.reporting_lines (manager_id) where line_type = 'solid';
insert into public.reporting_lines (user_id, manager_id, line_type, is_primary) select id, manager_id, 'solid', true from public.users where manager_id is not null;

create function app.sync_primary_line() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.removed_at is not null then
    delete from public.reporting_lines where (manager_id = new.id or user_id = new.id) and not is_primary;
  end if;
  if tg_op = 'UPDATE' and new.manager_id is not distinct from old.manager_id and new.removed_at is not distinct from old.removed_at then return new; end if;
  delete from public.reporting_lines where user_id = new.id and is_primary and manager_id is distinct from new.manager_id;
  if new.manager_id is not null then
    insert into public.reporting_lines (user_id, manager_id, line_type, is_primary) values (new.id, new.manager_id, 'solid', true)
    on conflict (user_id, manager_id) do update set is_primary = true, line_type = 'solid';
  end if;
  return new;
end $$;
create trigger sync_primary_line after insert or update on public.users for each row execute function app.sync_primary_line();

-- Self, anyone below me through solid lines (primary or second manager), Admin sees everyone. Never sideways or upward.
create or replace function app.can_see_user(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (
    target = auth.uid() or app.is_admin() or exists (
      with recursive chain as (
        select user_id as id from public.reporting_lines where manager_id = auth.uid() and line_type = 'solid'
        union
        select r.user_id from public.reporting_lines r join chain c on r.manager_id = c.id where r.line_type = 'solid'
      ) select 1 from chain where id = target))
$$;

create function app.managers_of(p_user uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select r.manager_id from public.reporting_lines r join public.users m on m.id = r.manager_id
  where r.user_id = p_user and r.line_type = 'solid' and m.is_active and m.removed_at is null
$$;
create function app.in_dept(p_dept text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.user_departments where user_id = auth.uid() and department_id = p_dept) $$;
-- Calling access: members in the Calling department, or older members who have no department yet.
create function app.in_calling() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_departments where user_id = auth.uid() and department_id = 'calling')
      or not exists (select 1 from public.user_departments where user_id = auth.uid())
$$;

-- Lead contacts stay with Calling, Managers and Admin.
create or replace function app.can_see_lead(p_owner uuid, p_lead uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (
    app.is_admin()
    or (app.my_role() = 'manager' and ((p_owner is null) or app.can_see_user(p_owner) or exists (select 1 from public.calls c where c.lead_id = p_lead and c.caller_id = auth.uid())))
    or (app.my_role() = 'caller' and app.in_calling() and ((p_owner is not null and app.can_see_user(p_owner)) or exists (select 1 from public.calls c where c.lead_id = p_lead and c.caller_id = auth.uid()))))
$$;

---------------------------------------------------------------- org chart placeholders (planned roles, owner TBC)
create table public.org_placeholders (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(btrim(label)) between 2 and 80),
  description text,
  manager_id uuid references public.users on delete set null,
  dotted_manager_id uuid references public.users on delete set null,
  department_id text references public.departments on update cascade on delete set null,
  status text not null default 'planned' check (status in ('planned','tbc')),
  sort int not null default 50
);

---------------------------------------------------------------- tasks: department, progress, private, Brain link
alter table public.tasks
  add column department_id text references public.departments on update cascade on delete set null,
  add column progress_percent int not null default 0 check (progress_percent between 0 and 100),
  add column is_private boolean not null default false,
  add column brain_page_id uuid,
  add column blocked_at timestamptz,
  add column blocked_escalated_at timestamptz;
create index tasks_dept_idx on public.tasks (department_id, status);

create function app.task_defaults() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.department_id is null then
    select ud.department_id into new.department_id from public.user_departments ud join public.departments d on d.id = ud.department_id
    where ud.user_id = new.assignee_id order by (d.lead_user_id = new.assignee_id) desc nulls last, d.sort limit 1;
  end if;
  if new.status = 'blocked' and (tg_op = 'INSERT' or old.status <> 'blocked') then new.blocked_at := now(); new.blocked_escalated_at := null;
  elsif new.status <> 'blocked' then new.blocked_at := null; end if;
  if new.status = 'completed' then new.progress_percent := 100; end if;
  return new;
end $$;
create trigger task_defaults before insert or update on public.tasks for each row execute function app.task_defaults();

create table public.task_comments (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks on delete cascade,
  author_id uuid references public.users on delete set null,
  author_name text not null,
  body text check (body is null or char_length(body) <= 4000),
  mentions uuid[] not null default '{}',
  link_url text check (link_url is null or link_url ~* '^https?://'),
  file_path text, file_name text, file_type text,
  created_at timestamptz not null default now()
);
create index task_comments_task_idx on public.task_comments (task_id, id);
create index task_comments_mentions_idx on public.task_comments using gin (mentions);

-- Who may see a task in full. Private Finance/HR work: assignee, assigner, Admin (and HR members for HR tasks).
create function app.task_visible(p_assignee uuid, p_assigner uuid, p_status public.approval_status, p_private boolean, p_dept text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (app.is_admin() or p_assigner = auth.uid() or (p_status in ('not_required','approved') and (
    p_assignee = auth.uid()
    or (not p_private and app.can_see_user(p_assignee))
    or (p_private and p_dept = 'hr' and app.in_dept('hr'))
    or (not p_private and exists (select 1 from public.task_comments c where c.task_id = p_id and auth.uid() = any(c.mentions))))))
$$;
create or replace function app.can_see_task(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks t where t.id = p and app.task_visible(t.assignee_id, t.assigner_id, t.approval_status, t.is_private, t.department_id, t.id))
$$;
drop policy "see tasks" on public.tasks;
create policy "see tasks" on public.tasks for select to authenticated using (app.task_visible(assignee_id, assigner_id, approval_status, is_private, department_id, id));
alter table public.task_comments enable row level security;
revoke all on public.task_comments from anon, authenticated;
grant select on public.task_comments to authenticated;
create policy "see comments of visible tasks" on public.task_comments for select to authenticated using (app.can_see_task(task_id));

---------------------------------------------------------------- activity feed
create table public.activity_events (
  id bigint generated always as identity primary key,
  actor_id uuid references public.users on delete set null,
  actor_name text not null default 'System',
  event_type text not null,
  entity_type text not null,
  entity_id text,
  department_id text references public.departments on update cascade on delete set null,
  person_id uuid references public.users on delete set null,
  summary text not null,
  is_private boolean not null default false,
  created_at timestamptz not null default now()
);
create index activity_events_time_idx on public.activity_events (created_at desc);
create index activity_events_person_idx on public.activity_events (person_id, created_at desc);
create index activity_events_dept_idx on public.activity_events (department_id, created_at desc);
alter table public.activity_events enable row level security;
revoke all on public.activity_events from anon, authenticated;
grant select on public.activity_events to authenticated;
create policy "team feed" on public.activity_events for select to authenticated using (app.is_active_user() and (
  not is_private or app.is_admin() or actor_id = auth.uid() or person_id = auth.uid()
  or (entity_type = 'task' and app.can_see_task(entity_id::uuid))));

create function app.event(p_type text, p_entity text, p_entity_id text, p_dept text, p_person uuid, p_summary text, p_private boolean default false) returns void
language sql security definer set search_path = '' as $$
  insert into public.activity_events (actor_id, actor_name, event_type, entity_type, entity_id, department_id, person_id, summary, is_private)
  values (auth.uid(), app.actor_name(), p_type, p_entity, p_entity_id, p_dept, p_person, left(p_summary, 300), coalesce(p_private, false))
$$;

create function app.task_events() returns trigger language plpgsql security definer set search_path = '' as $$
declare live boolean := new.approval_status in ('not_required','approved'); who text := app.uname(new.assignee_id); me text := app.actor_name();
begin
  if not live or new.is_sample then return null; end if;
  if tg_op = 'INSERT' or old.approval_status not in ('not_required','approved') then
    perform app.event('task_created', 'task', new.id::text, new.department_id, new.assignee_id,
      case when new.assigner_id is null then 'New task for ' || who || ': ' || new.title
           when new.assigner_id = new.assignee_id then who || ' added a task: ' || new.title
           else coalesce(app.uname(new.assigner_id), me) || ' gave ' || who || ' a task: ' || new.title end, new.is_private);
  elsif new.status <> old.status then
    perform app.event('task_status', 'task', new.id::text, new.department_id, new.assignee_id,
      me || case new.status when 'completed' then ' finished: ' when 'in_progress' then ' started: ' when 'blocked' then ' is blocked on: '
        when 'submitted' then ' sent proof for: ' when 'cancelled' then ' cancelled: ' else ' reopened: ' end || new.title
        || case when new.assignee_id is distinct from auth.uid() then ' (' || who || ')' else '' end, new.is_private);
  elsif new.progress_percent <> old.progress_percent then
    perform app.event('task_progress', 'task', new.id::text, new.department_id, new.assignee_id, who || ' is ' || new.progress_percent || '% done: ' || new.title, new.is_private);
  end if;
  return null;
end $$;
create trigger task_events after insert or update on public.tasks for each row execute function app.task_events();

---------------------------------------------------------------- task create (department, private, Brain page) + progress, meta, comments
drop function public.task_create(jsonb);
create function public.task_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare who uuid := coalesce(nullif(p->>'assignee_id', '')::uuid, auth.uid()); lid uuid := nullif(p->>'lead_id', '')::uuid;
  live boolean; t public.tasks; par uuid := nullif(p->>'parent_id', '')::uuid; mid uuid := nullif(p->>'meeting_id', '')::uuid;
  dep text := nullif(p->>'department_id', ''); bp uuid := nullif(p->>'brain_page_id', '')::uuid; priv boolean;
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'title'), '') is null or char_length(btrim(p->>'title')) < 2 then raise exception 'Write what needs to be done.' using errcode = 'P0001', hint = 'title'; end if;
  if not exists (select 1 from public.users where id = who and is_active and removed_at is null) then raise exception 'Pick someone from the team.' using errcode = 'P0001', hint = 'assignee_id'; end if;
  if lid is not null then perform app.lead_check(lid); end if;
  if mid is not null and not app.can_see_meeting(mid) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  if par is not null and not app.can_see_task(par) then raise exception 'Main task not found.' using errcode = 'P0001'; end if;
  if dep is not null and not exists (select 1 from public.departments where id = dep) then raise exception 'Pick a department from the list.' using errcode = 'P0001', hint = 'department_id'; end if;
  if bp is not null and not app.can_read_brain(bp) then raise exception 'Brain page not found.' using errcode = 'P0001', hint = 'brain_page_id'; end if;
  if dep is null then
    select ud.department_id into dep from public.user_departments ud join public.departments d on d.id = ud.department_id
    where ud.user_id = who order by (d.lead_user_id = who) desc nulls last, d.sort limit 1;
  end if;
  priv := coalesce((p->>'is_private')::boolean, (select is_private_default from public.departments where id = dep), false);
  if priv and dep not in ('finance','hr') then priv := false; end if;
  live := app.is_admin() or who = auth.uid();
  insert into public.tasks (title, description, type, lead_id, assignee_id, assigner_id, priority, due_at, proof_required, parent_id,
    approval_status, approved_by, approved_at, source_type, source_meeting_id, source_quote, source_ts, needs_confirmation, department_id, is_private, brain_page_id)
  values (btrim(p->>'title'), nullif(btrim(p->>'description'), ''), coalesce(nullif(p->>'type', ''), 'Other'), lid, who, auth.uid(),
    coalesce(nullif(p->>'priority', ''), 'normal'), nullif(p->>'due_at', '')::timestamptz, coalesce((p->>'proof_required')::boolean, false), par,
    case when live and mid is null then 'not_required' else 'pending' end::public.approval_status,
    case when live and mid is null and who <> auth.uid() then auth.uid() end, case when live and mid is null and who <> auth.uid() then now() end,
    case when mid is not null then 'meeting' else 'manual' end, mid, nullif(btrim(p->>'source_quote'), ''), nullif(p->>'source_ts', '')::int,
    coalesce((p->>'needs_confirmation')::boolean, false), dep, priv, bp)
  returning * into t;
  if t.approval_status = 'not_required' then
    perform app.log(lid, 'task', 'Task added: ' || t.title || ' → ' || app.uname(who), jsonb_build_object('task_id', t.id), case when lid is null then t.id end);
    perform app.notify(who, 'task', 'New task: ' || t.title, 'From ' || app.actor_name() || E'\n' || app.task_wa_detail(t), '/tasks?task=' || t.id);
  else
    perform app.log(null, 'task', 'Sent for Admin review: ' || t.title || ' → ' || app.uname(who), jsonb_build_object('task_id', t.id), t.id);
    perform app.task_audit('task_sent_for_review', t, jsonb_build_object('assignee', app.uname(who)));
    if mid is null then perform app.notify_admins_review(app.actor_name() || ' wants to give ' || app.uname(who) || ' a task: ' || t.title); end if;
  end if;
  return jsonb_build_object('id', t.id, 'live', t.approval_status = 'not_required');
end $$;

create function app.task_boss(t public.tasks) returns boolean language sql stable security definer set search_path = '' as
$$ select t.assigner_id = auth.uid() or app.is_admin() or (t.assignee_id <> auth.uid() and not t.is_private and app.can_see_user(t.assignee_id)) $$;

create function public.task_set_progress(p_id uuid, p_percent int) returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_id;
  if t.id is null or not app.can_see_task(p_id) then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  if t.approval_status not in ('not_required','approved') then raise exception 'This task is waiting for Admin review.' using errcode = 'P0001'; end if;
  if not (t.assignee_id = auth.uid() or app.task_boss(t)) then raise exception 'Only the assignee or their manager can update this task.' using errcode = '42501'; end if;
  if p_percent is null or p_percent < 0 or p_percent > 100 then raise exception 'Progress is a number from 0 to 100.' using errcode = 'P0001', hint = 'progress'; end if;
  update public.tasks set progress_percent = p_percent, updated_at = now(),
    status = case when status = 'todo' and p_percent > 0 then 'in_progress' else status end where id = p_id;
end $$;

create function public.task_set_meta(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks; dep text; bp uuid;
begin
  select * into t from public.tasks where id = p_id;
  if t.id is null or not app.can_see_task(p_id) then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  if not (t.assignee_id = auth.uid() or app.task_boss(t)) then raise exception 'Only the assignee or their manager can change this task.' using errcode = '42501'; end if;
  if p ? 'department_id' then
    dep := nullif(p->>'department_id', '');
    if dep is not null and not exists (select 1 from public.departments where id = dep) then raise exception 'Pick a department from the list.' using errcode = 'P0001'; end if;
    if not app.task_boss(t) then raise exception 'Only the person who gave the task or a manager can move it.' using errcode = '42501'; end if;
    update public.tasks set department_id = dep, is_private = is_private and dep in ('finance','hr'), updated_at = now() where id = p_id;
  end if;
  if p ? 'is_private' then
    if not (t.assigner_id = auth.uid() or app.is_admin()) then raise exception 'Only the person who gave the task or Admin can change privacy.' using errcode = '42501'; end if;
    if (p->>'is_private')::boolean and coalesce((select department_id from public.tasks where id = p_id), '') not in ('finance','hr') then
      raise exception 'Only Finance and HR tasks can be private.' using errcode = 'P0001'; end if;
    update public.tasks set is_private = (p->>'is_private')::boolean, updated_at = now() where id = p_id;
  end if;
  if p ? 'brain_page_id' then
    bp := nullif(p->>'brain_page_id', '')::uuid;
    if bp is not null and not app.can_read_brain(bp) then raise exception 'Brain page not found.' using errcode = 'P0001'; end if;
    update public.tasks set brain_page_id = bp, updated_at = now() where id = p_id;
  end if;
end $$;

create function public.task_comment_add(p_task uuid, p_body text, p_mentions uuid[] default '{}', p_link text default null, p_file_path text default null, p_file_name text default null, p_file_type text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare t public.tasks; cid bigint; m uuid; ment uuid[] := '{}'; tell uuid; me text := app.actor_name(); short text;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null or not app.can_see_task(p_task) then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  if nullif(btrim(p_body), '') is null and nullif(btrim(p_link), '') is null and p_file_path is null then raise exception 'Write a comment or add a file or link.' using errcode = 'P0001', hint = 'body'; end if;
  if nullif(btrim(p_link), '') is not null and btrim(p_link) !~* '^https?://' then raise exception 'Paste the full link, starting with https://' using errcode = 'P0001', hint = 'link'; end if;
  if p_file_path is not null and p_file_path not like 'task/' || p_task || '/%' then raise exception 'File not found.' using errcode = 'P0001'; end if;
  foreach m in array coalesce(p_mentions, '{}') loop
    if m <> auth.uid() and exists (select 1 from public.users where id = m and is_active and removed_at is null)
       and (not t.is_private or m in (t.assignee_id, t.assigner_id) or exists (select 1 from public.users where id = m and role = 'admin')) then ment := array_append(ment, m); end if;
  end loop;
  insert into public.task_comments (task_id, author_id, author_name, body, mentions, link_url, file_path, file_name, file_type)
  values (p_task, auth.uid(), me, nullif(btrim(p_body), ''), ment, nullif(btrim(p_link), ''), p_file_path, left(p_file_name, 200), left(p_file_type, 100)) returning id into cid;
  update public.tasks set updated_at = now() where id = p_task;
  short := coalesce(left(nullif(btrim(p_body), ''), 160), case when p_file_path is not null then 'Added a file: ' || coalesce(p_file_name, 'file') else 'Added a link' end);
  perform app.log(t.lead_id, 'note', 'Comment: ' || short, jsonb_build_object('task_id', p_task, 'comment', cid), case when t.lead_id is null then p_task end);
  foreach m in array ment loop perform app.notify(m, 'mention', me || ' mentioned you: ' || t.title, short, '/tasks?task=' || p_task); end loop;
  for tell in select distinct x from unnest(array[t.assignee_id, t.assigner_id]) x where x is not null and not x = any(ment) loop
    perform app.notify(tell, 'comment', me || ' commented: ' || t.title, short, '/tasks?task=' || p_task, false);
  end loop;
  perform app.event('task_comment', 'task', p_task::text, t.department_id, t.assignee_id, me || ' commented on: ' || t.title, t.is_private);
  return cid;
end $$;

-- Task titles and status across the team (transparency). Private work is left out unless you may see it.
create function public.team_board(p_department text default null, p_person uuid default null, p_days int default 14)
returns table (id uuid, title text, status public.task_status, priority text, due_at timestamptz, assignee_id uuid, assignee_name text,
  department_id text, progress_percent int, updated_at timestamptz, completed_at timestamptz, block_reason text, full_access boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, t.status, t.priority, t.due_at, t.assignee_id, u.full_name, t.department_id, t.progress_percent, t.updated_at, t.completed_at,
    case when app.can_see_task(t.id) then t.block_reason end, app.can_see_task(t.id)
  from public.tasks t join public.users u on u.id = t.assignee_id
  where app.is_active_user() and t.approval_status in ('not_required','approved') and not t.is_sample and u.removed_at is null
    and (not t.is_private or app.can_see_task(t.id))
    and (p_department is null or t.department_id = p_department) and (p_person is null or t.assignee_id = p_person)
    and (t.status in ('todo','in_progress','blocked','submitted') or (t.status = 'completed' and t.completed_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 14), 90)))))
  order by case t.status when 'blocked' then 0 when 'in_progress' then 1 when 'todo' then 2 when 'submitted' then 3 else 4 end, t.due_at nulls last
  limit 800
$$;

---------------------------------------------------------------- announcements
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  body text check (body is null or char_length(body) <= 4000),
  department_id text references public.departments on update cascade on delete cascade,
  pinned_until timestamptz,
  author_id uuid references public.users on delete set null,
  author_name text not null,
  created_at timestamptz not null default now()
);
create index announcements_time_idx on public.announcements (created_at desc);
alter table public.announcements enable row level security;
revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to authenticated;
create policy "team reads announcements" on public.announcements for select to authenticated using (app.is_active_user());

create function app.can_lead_dept(p_dept text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_admin() or (p_dept is not null and (
    exists (select 1 from public.departments where id = p_dept and lead_user_id = auth.uid())
    or exists (select 1 from public.user_departments where user_id = auth.uid() and department_id = p_dept and (can_publish or app.my_role() = 'manager'))))
$$;

create function public.announcement_post(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare aid uuid; dep text := nullif(p->>'department_id', ''); days int := coalesce(nullif(p->>'pin_days', '')::int, 7); u record; me text := app.actor_name();
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if dep is null and not (app.is_admin() or app.my_role() = 'manager') then raise exception 'Only Admin and Managers can post to everyone.' using errcode = '42501'; end if;
  if dep is not null and not app.can_lead_dept(dep) then raise exception 'Only the department lead, a Manager in it or Admin can post here.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'title'), '') is null then raise exception 'Write a short headline.' using errcode = 'P0001', hint = 'title'; end if;
  insert into public.announcements (title, body, department_id, pinned_until, author_id, author_name)
  values (btrim(p->>'title'), nullif(btrim(p->>'body'), ''), dep, case when days > 0 then now() + make_interval(days => least(days, 90)) end, auth.uid(), me) returning id into aid;
  for u in select x.id from public.users x where x.is_active and x.removed_at is null and not x.is_sample and x.id <> auth.uid()
           and (dep is null or exists (select 1 from public.user_departments d where d.user_id = x.id and d.department_id = dep)) loop
    perform app.notify(u.id, 'announcement', '📌 ' || btrim(p->>'title'), left(nullif(btrim(p->>'body'), ''), 300), case when dep is null then '/' else '/departments/' || dep end);
  end loop;
  perform app.event('announcement', 'announcement', aid::text, dep, null, me || ' posted: ' || btrim(p->>'title'));
  return aid;
end $$;
create function public.announcement_remove(p_id uuid, p_unpin_only boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_id;
  if a.id is null then raise exception 'Announcement not found.' using errcode = 'P0001'; end if;
  if not (app.is_admin() or a.author_id = auth.uid()) then raise exception 'Only the author or Admin can change this.' using errcode = '42501'; end if;
  if p_unpin_only then update public.announcements set pinned_until = now() where id = p_id; else delete from public.announcements where id = p_id; end if;
end $$;

---------------------------------------------------------------- people: directory card, admin edits (title, departments, lines), feedback
create function public.person_card(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.is_active_user() and u.id is not null and (not u.is_sample or app.is_admin() or u.id = auth.uid()) then jsonb_build_object(
    'id', u.id, 'full_name', u.full_name, 'role', u.role, 'title', u.title, 'is_active', u.is_active, 'removed', u.removed_at is not null, 'is_sample', u.is_sample,
    'joined', u.created_at, 'last_seen_at', u.last_seen_at, 'away_from', u.away_from, 'away_until', u.away_until,
    'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'short', d.short, 'colour', d.colour, 'lead', d.lead_user_id = u.id, 'can_publish', ud.can_publish) order by d.sort), '[]')
                    from public.user_departments ud join public.departments d on d.id = ud.department_id where ud.user_id = u.id),
    'managers', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.full_name, 'type', r.line_type, 'primary', r.is_primary) order by r.is_primary desc, m.full_name), '[]')
                 from public.reporting_lines r join public.users m on m.id = r.manager_id where r.user_id = u.id and m.removed_at is null),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'type', r.line_type, 'primary', r.is_primary, 'title', x.title) order by x.full_name), '[]')
                from public.reporting_lines r join public.users x on x.id = r.user_id where r.manager_id = u.id and x.is_active and x.removed_at is null and (not x.is_sample or app.is_admin())),
    'can_manage', u.id <> auth.uid() and app.can_see_user(u.id),
    'contact', case when app.is_admin() or u.id = auth.uid() or (app.my_role() = 'manager' and app.can_see_user(u.id)) then
      jsonb_build_object('email', u.email, 'phone', u.phone, 'whatsapp', u.whatsapp_number, 'has_real_email', u.has_real_email) end) end
  from (select 1) one left join public.users u on u.id = p_id
$$;

create function public.admin_set_profile(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u public.users; d text; old_d text[]; new_d text[]; first boolean;
begin
  perform app.require_admin();
  select * into u from public.users where id = p_id and removed_at is null;
  if u.id is null then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  if p ? 'title' then update public.users set title = nullif(btrim(p->>'title'), '') where id = p_id; end if;
  if p ? 'away_from' or p ? 'away_until' then
    if nullif(p->>'away_until', '') is not null and nullif(p->>'away_from', '') is not null and (p->>'away_until')::date < (p->>'away_from')::date then
      raise exception 'Away until must be after away from.' using errcode = 'P0001', hint = 'away_until'; end if;
    update public.users set away_from = nullif(p->>'away_from', '')::date, away_until = nullif(p->>'away_until', '')::date where id = p_id;
  end if;
  if p ? 'departments' then
    select coalesce(array_agg(department_id order by department_id), '{}') into old_d from public.user_departments where user_id = p_id;
    first := not exists (select 1 from public.user_departments where user_id = p_id);
    delete from public.user_departments where user_id = p_id and department_id not in (select jsonb_array_elements_text(p->'departments'));
    for d in select jsonb_array_elements_text(p->'departments') loop
      if not exists (select 1 from public.departments where id = d) then raise exception 'Unknown department.' using errcode = 'P0001'; end if;
      insert into public.user_departments (user_id, department_id, can_publish) values (p_id, d, coalesce((p->'publish') ? d, false))
      on conflict (user_id, department_id) do update set can_publish = coalesce((p->'publish') ? d, user_departments.can_publish);
    end loop;
    if p ? 'publish' then update public.user_departments set can_publish = (p->'publish') ? department_id where user_id = p_id; end if;
    select coalesce(array_agg(department_id order by department_id), '{}') into new_d from public.user_departments where user_id = p_id;
    if old_d is distinct from new_d then
      insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
      values (auth.uid(), app.actor_name(), 'departments_changed', 'user', p_id::text, u.full_name, jsonb_build_object('from', old_d, 'to', new_d));
    end if;
    if first and array_length(new_d, 1) > 0 and u.onboarded_at is null and not u.is_sample and u.role <> 'admin' then perform app.onboarding_assign(p_id); end if;
  end if;
end $$;

-- Second manager (dual reporting) and dotted lines. The primary manager stays in Team members → Edit.
create function public.admin_set_lines(p_id uuid, p_lines jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u public.users; l jsonb; m public.users; before jsonb; after jsonb;
begin
  perform app.require_admin();
  select * into u from public.users where id = p_id and removed_at is null;
  if u.id is null then raise exception 'Team member not found.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('manager', app.uname(manager_id), 'type', line_type) order by manager_id), '[]') into before from public.reporting_lines where user_id = p_id and not is_primary;
  delete from public.reporting_lines where user_id = p_id and not is_primary;
  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]')) loop
    select * into m from public.users where id = (l->>'manager_id')::uuid and is_active and removed_at is null;
    if m.id is null then raise exception 'Pick an active team member.' using errcode = 'P0001', hint = 'lines'; end if;
    if m.id = p_id then raise exception 'Someone cannot report to themselves.' using errcode = 'P0001', hint = 'lines'; end if;
    if coalesce(l->>'type', 'solid') = 'solid' and m.role = 'caller' then raise exception '% is a Member. A second manager must be a Manager or Admin.', m.full_name using errcode = 'P0001', hint = 'lines'; end if;
    if exists (with recursive below as (select user_id as id from public.reporting_lines where manager_id = p_id and line_type = 'solid'
               union select r.user_id from public.reporting_lines r join below b on r.manager_id = b.id where r.line_type = 'solid') select 1 from below where id = m.id) then
      raise exception '% already reports to % — that would make a loop.', m.full_name, u.full_name using errcode = 'P0001', hint = 'lines'; end if;
    insert into public.reporting_lines (user_id, manager_id, line_type, is_primary) values (p_id, m.id, coalesce(l->>'type', 'solid'), false) on conflict (user_id, manager_id) do nothing;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('manager', app.uname(manager_id), 'type', line_type) order by manager_id), '[]') into after from public.reporting_lines where user_id = p_id and not is_primary;
  if before is distinct from after then
    insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
    values (auth.uid(), app.actor_name(), 'reporting_lines_changed', 'user', p_id::text, u.full_name, jsonb_build_object('from', before, 'to', after));
  end if;
end $$;

create function public.admin_save_department(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare d public.departments;
begin
  perform app.require_admin();
  select * into d from public.departments where id = p->>'id';
  if d.id is null then raise exception 'Department not found.' using errcode = 'P0001'; end if;
  if nullif(p->>'lead_user_id', '') is not null and not exists (select 1 from public.users where id = (p->>'lead_user_id')::uuid and is_active and removed_at is null) then
    raise exception 'Pick an active team member as lead.' using errcode = 'P0001', hint = 'lead_user_id'; end if;
  update public.departments set name = coalesce(nullif(btrim(p->>'name'), ''), name), short = coalesce(nullif(btrim(p->>'short'), ''), short),
    description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
    lead_user_id = case when p ? 'lead_user_id' then nullif(p->>'lead_user_id', '')::uuid else lead_user_id end,
    status = coalesce(nullif(p->>'status', ''), status) where id = d.id;
  if nullif(p->>'lead_user_id', '') is not null then
    insert into public.user_departments (user_id, department_id, can_publish) values ((p->>'lead_user_id')::uuid, d.id, true)
    on conflict (user_id, department_id) do update set can_publish = true;
  end if;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (auth.uid(), app.actor_name(), 'department_saved', 'department', d.id, d.name, p - 'id');
end $$;

create function public.admin_save_placeholder(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if coalesce((p->>'remove')::boolean, false) then delete from public.org_placeholders where id = (p->>'id')::uuid; return; end if;
  if nullif(btrim(p->>'label'), '') is null then raise exception 'Give the planned role a name.' using errcode = 'P0001', hint = 'label'; end if;
  if nullif(p->>'id', '') is null then
    insert into public.org_placeholders (label, description, manager_id, dotted_manager_id, department_id, status)
    values (btrim(p->>'label'), nullif(btrim(p->>'description'), ''), nullif(p->>'manager_id', '')::uuid, nullif(p->>'dotted_manager_id', '')::uuid, nullif(p->>'department_id', ''), coalesce(nullif(p->>'status', ''), 'planned'));
  else
    update public.org_placeholders set label = btrim(p->>'label'), description = nullif(btrim(p->>'description'), ''), manager_id = nullif(p->>'manager_id', '')::uuid,
      dotted_manager_id = nullif(p->>'dotted_manager_id', '')::uuid, department_id = nullif(p->>'department_id', ''), status = coalesce(nullif(p->>'status', ''), status) where id = (p->>'id')::uuid;
  end if;
end $$;

create table public.person_feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users on delete cascade,
  author_id uuid references public.users on delete set null,
  author_name text not null,
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  created_at timestamptz not null default now()
);
create index person_feedback_user_idx on public.person_feedback (user_id, id desc);
alter table public.person_feedback enable row level security;
revoke all on public.person_feedback from anon, authenticated;
grant select on public.person_feedback to authenticated;
create policy "feedback: person, their managers, Admin" on public.person_feedback for select to authenticated using (app.is_active_user() and (user_id = auth.uid() or app.can_see_user(user_id)));
create function public.feedback_add(p_user uuid, p_body text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user = auth.uid() or not app.can_see_user(p_user) or app.my_role() not in ('admin','manager') then raise exception 'Only their manager or Admin can add feedback.' using errcode = '42501'; end if;
  if nullif(btrim(p_body), '') is null then raise exception 'Write the feedback first.' using errcode = 'P0001', hint = 'body'; end if;
  insert into public.person_feedback (user_id, author_id, author_name, body) values (p_user, auth.uid(), app.actor_name(), btrim(p_body));
  perform app.notify(p_user, 'feedback', 'New feedback from ' || app.actor_name(), left(btrim(p_body), 200), '/team/' || p_user, false);
end $$;

---------------------------------------------------------------- org data readable by the whole team
alter table public.departments enable row level security;
alter table public.user_departments enable row level security;
alter table public.reporting_lines enable row level security;
alter table public.org_placeholders enable row level security;
revoke all on public.departments, public.user_departments, public.reporting_lines, public.org_placeholders from anon, authenticated;
grant select on public.departments, public.user_departments, public.reporting_lines, public.org_placeholders to authenticated;
create policy "team reads departments" on public.departments for select to authenticated using (app.is_active_user());
create policy "team reads department members" on public.user_departments for select to authenticated using (app.is_active_user());
create policy "team reads reporting lines" on public.reporting_lines for select to authenticated using (app.is_active_user());
create policy "team reads planned roles" on public.org_placeholders for select to authenticated using (app.is_active_user());

-- Everyone may find everyone (names, titles, departments). Contacts stay out.
drop function public.team_directory();
create function public.team_directory() returns table (id uuid, full_name text, role public.user_role, title text, departments text[])
language sql stable security definer set search_path = '' as $$
  select u.id, u.full_name, u.role, u.title, (select coalesce(array_agg(department_id order by department_id), '{}') from public.user_departments where user_id = u.id)
  from public.users u where app.is_active_user() and u.is_active and u.removed_at is null and (not u.is_sample or app.is_admin() or u.id = auth.uid())
  order by case u.role when 'admin' then 0 when 'manager' then 1 else 2 end, u.full_name
$$;
