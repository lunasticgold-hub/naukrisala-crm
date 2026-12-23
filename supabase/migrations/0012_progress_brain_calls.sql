-- NaukriSala CRM v2, part 2: progress + RAG, KPIs and goals, daily updates for every department, Brain, founder calls, schedules, seed.

---------------------------------------------------------------- progress settings + scoring (formulas shown in the app)
insert into public.app_settings (key, value) values ('progress', '{"green_pct":70,"amber_pct":40,"red_overdue":3,"overloaded":15}') on conflict (key) do nothing;

-- Consecutive working days (Mon-Sat) with the daily update sent before the deadline. Sundays and away days are skipped.
create function app.update_streak(p_user uuid) returns int language plpgsql stable security definer set search_path = '' as $$
declare d date := app.today_ist(); n int := 0; i int := 0; due time := coalesce((select (value->>'due')::time from public.app_settings where key = 'daily_update'), '20:30');
  up public.daily_updates; u public.users;
begin
  select * into u from public.users where id = p_user;
  if not exists (select 1 from public.daily_updates where user_id = p_user and day = d) then d := d - 1; end if;
  while i < 120 loop
    i := i + 1;
    if extract(isodow from d) = 7 or (u.away_from is not null and d between u.away_from and coalesce(u.away_until, u.away_from)) then d := d - 1; continue; end if;
    exit when d < (u.created_at at time zone 'Asia/Kolkata')::date;
    select * into up from public.daily_updates where user_id = p_user and day = d;
    exit when up.id is null or (up.submitted_at at time zone 'Asia/Kolkata')::date > d or (up.submitted_at at time zone 'Asia/Kolkata')::time > due;
    n := n + 1; d := d - 1;
  end loop;
  return n;
end $$;

-- Scheduled jobs run without a signed-in person.
create function app.is_system() returns boolean language sql stable set search_path = '' as
$$ select auth.uid() is null and session_user not in ('authenticator','anon','authenticated') $$;

-- One row per active person, visible to the whole team: counts only, never titles of private work.
create function public.team_progress(p_from date default null, p_to date default null)
returns table (id uuid, full_name text, role public.user_role, title text, departments text[], managers uuid[], is_away boolean, last_active timestamptz,
  due int, due_so_far int, done_of_due int, done int, overdue int, overdue_24 int, blocked int, blocked_24 int, in_progress int, not_started int, open_tasks int, workload int,
  update_today boolean, update_late boolean, update_missing boolean, streak int, calls int, connected int, demos int, pct int, rag text, rag_reason text)
language sql stable security definer set search_path = '' as $$
  with s as (select coalesce((select value from public.app_settings where key = 'progress'), '{}') v, coalesce((select value from public.app_settings where key = 'daily_update'), '{}') du),
  r as (select coalesce(p_from, app.today_ist()) f, coalesce(p_to, coalesce(p_from, app.today_ist())) t),
  b as (select (r.f::timestamp at time zone 'Asia/Kolkata') st, ((r.t + 1)::timestamp at time zone 'Asia/Kolkata') en from r),
  ppl as (select u.* from public.users u where (app.is_active_user() or app.is_system()) and u.is_active and u.removed_at is null and (not u.is_sample or app.is_admin())),
  x as (
    select p.id, p.full_name, p.role, p.title,
      (select coalesce(array_agg(ud.department_id order by ud.department_id), '{}') from public.user_departments ud where ud.user_id = p.id) departments,
      (select coalesce(array_agg(rl.manager_id), '{}') from public.reporting_lines rl where rl.user_id = p.id and rl.line_type = 'solid') managers,
      coalesce(p.away_from is not null and app.today_ist() between p.away_from and coalesce(p.away_until, p.away_from), false) is_away,
      greatest(p.last_seen_at, (select max(a.created_at) from public.activity_events a where a.actor_id = p.id)) last_active,
      tk.due, tk.due_so_far, tk.done_of_due, tk.done, tk.overdue, tk.overdue_24, tk.blocked, tk.blocked_24, tk.in_progress, tk.not_started, tk.open_tasks, tk.workload,
      ups.update_today, ups.update_late, app.update_streak(p.id) streak, cl.calls, cl.connected, cl.demos
    from ppl p cross join b
    cross join lateral (select
        count(*) filter (where t.due_at >= b.st and t.due_at < b.en and t.status <> 'cancelled')::int due,
        count(*) filter (where t.due_at >= b.st and t.due_at < least(b.en, now()) and t.status <> 'cancelled')::int due_so_far,
        count(*) filter (where t.due_at >= b.st and t.due_at < least(b.en, now()) and t.status = 'completed')::int done_of_due,
        count(*) filter (where t.status = 'completed' and t.completed_at >= b.st and t.completed_at < b.en)::int done,
        count(*) filter (where t.status in ('todo','in_progress','blocked') and t.due_at < now())::int overdue,
        count(*) filter (where t.status in ('todo','in_progress','blocked') and t.due_at < now() - interval '24 hours')::int overdue_24,
        count(*) filter (where t.status = 'blocked')::int blocked,
        count(*) filter (where t.status = 'blocked' and t.blocked_at < now() - interval '24 hours')::int blocked_24,
        count(*) filter (where t.status = 'in_progress')::int in_progress,
        count(*) filter (where t.status = 'todo')::int not_started,
        count(*) filter (where t.status in ('todo','in_progress','blocked','submitted'))::int open_tasks,
        coalesce(sum(case t.priority when 'urgent' then 3 when 'high' then 3 when 'normal' then 2 else 1 end) filter (where t.status in ('todo','in_progress','blocked')), 0)::int workload
      from public.tasks t where t.assignee_id = p.id and t.approval_status in ('not_required','approved') and not t.is_sample) tk
    cross join lateral (select d.id is not null update_today,
        coalesce(d.id is not null and (d.submitted_at at time zone 'Asia/Kolkata')::time > coalesce((select (s.du->>'due')::time from s), '20:30'), false) update_late
      from (select 1) o left join public.daily_updates d on d.user_id = p.id and d.day = app.today_ist()) ups
    cross join lateral (select count(*)::int calls, count(*) filter (where c.outcome not in ('no_answer','busy','switched_off','wrong_number'))::int connected,
        count(*) filter (where c.outcome = 'demo_booked')::int demos
      from public.calls c where c.caller_id = p.id and c.created_at >= b.st and c.created_at < b.en) cl
  ),
  y as (select x.*,
      (not x.update_today and x.role <> 'admin' and not x.is_away and extract(isodow from app.today_ist()) <> 7
        and (now() at time zone 'Asia/Kolkata')::time >= coalesce((select (s.du->>'missing_after')::time from s), '21:00')) update_missing,
      case when x.due_so_far > 0 then round(100.0 * x.done_of_due / x.due_so_far)::int end pct,
      (select (v->>'green_pct')::int from s) g, (select (v->>'amber_pct')::int from s) a, (select (v->>'red_overdue')::int from s) ro
    from x)
  select y.id, y.full_name, y.role, y.title, y.departments, y.managers, y.is_away, y.last_active, y.due, y.due_so_far, y.done_of_due, y.done, y.overdue, y.overdue_24,
    y.blocked, y.blocked_24, y.in_progress, y.not_started, y.open_tasks, y.workload, y.update_today, y.update_late, y.update_missing, y.streak, y.calls, y.connected, y.demos, y.pct,
    case when y.is_away then 'away'
         when coalesce(y.pct < y.a, false) or y.overdue >= y.ro or y.blocked_24 > 0 or y.update_missing then 'red'
         when coalesce(y.pct < y.g, false) or y.overdue >= 1 or y.update_late then 'amber'
         else 'green' end,
    case when y.is_away then 'Away'
      else nullif(concat_ws(' · ',
        case when y.pct is not null and y.pct < y.g then y.pct || '% of due tasks done' end,
        case when y.overdue > 0 then y.overdue || ' overdue' end,
        case when y.blocked_24 > 0 then y.blocked_24 || ' blocked over 24h' end,
        case when y.update_missing then 'daily update missing' when y.update_late then 'daily update late' end), '') end
  from y
  order by case y.role when 'admin' then 0 when 'manager' then 1 else 2 end, y.full_name
$$;

-- Daily-update status for the last N days (on time / late / missing / Sunday / away / not yet), for the streak calendar.
create function public.update_calendar(p_user uuid, p_days int default 28) returns table (day date, state text)
language sql stable security definer set search_path = '' as $$
  select g.d::date, case
      when not app.is_active_user() then null
      when extract(isodow from g.d) = 7 then 'sunday'
      when u.away_from is not null and g.d::date between u.away_from and coalesce(u.away_until, u.away_from) then 'away'
      when g.d::date < (u.created_at at time zone 'Asia/Kolkata')::date then 'before'
      when d.id is null then case when g.d::date = app.today_ist() then 'not_yet' else 'missing' end
      when (d.submitted_at at time zone 'Asia/Kolkata')::date > d.day or (d.submitted_at at time zone 'Asia/Kolkata')::time > coalesce((select (value->>'due')::time from public.app_settings where key = 'daily_update'), '20:30') then 'late'
      else 'on_time' end
  from public.users u cross join generate_series(app.today_ist() - greatest(1, least(p_days, 90)) + 1, app.today_ist(), interval '1 day') g(d)
  left join public.daily_updates d on d.user_id = u.id and d.day = g.d::date
  where u.id = p_user
  order by 1
$$;

create function public.progress_settings_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if (p->>'green_pct')::int not between 1 and 100 or (p->>'amber_pct')::int not between 0 and 99 or (p->>'amber_pct')::int >= (p->>'green_pct')::int
     or (p->>'red_overdue')::int not between 1 and 50 or (p->>'overloaded')::int not between 3 and 200 then
    raise exception 'Check the numbers: amber must be below green, and all must be sensible.' using errcode = 'P0001'; end if;
  update public.app_settings set value = jsonb_build_object('green_pct', (p->>'green_pct')::int, 'amber_pct', (p->>'amber_pct')::int, 'red_overdue', (p->>'red_overdue')::int, 'overloaded', (p->>'overloaded')::int), updated_at = now() where key = 'progress';
end $$;

---------------------------------------------------------------- KPIs and goals
create table public.kpi_definitions (
  id bigint generated always as identity primary key,
  department_id text not null references public.departments on update cascade on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  unit text not null default '',
  source text not null default 'manual' check (source in ('calls','connected','demos','tasks_done','manual')),
  daily_target numeric check (daily_target is null or daily_target >= 0),
  weekly_target numeric check (weekly_target is null or weekly_target >= 0),
  sort int not null default 50, active boolean not null default true
);
alter table public.daily_updates add column kpis jsonb not null default '{}';

create function app.kpi_value(k public.kpi_definitions, p_users uuid[], p_from date, p_to date) returns numeric
language sql stable security definer set search_path = '' as $$
  with b as (select (p_from::timestamp at time zone 'Asia/Kolkata') st, ((p_to + 1)::timestamp at time zone 'Asia/Kolkata') en)
  select case k.source
    when 'calls' then (select count(*) from public.calls c, b where c.caller_id = any(p_users) and c.created_at >= b.st and c.created_at < b.en)
    when 'connected' then (select count(*) from public.calls c, b where c.caller_id = any(p_users) and c.created_at >= b.st and c.created_at < b.en and c.outcome not in ('no_answer','busy','switched_off','wrong_number'))
    when 'demos' then (select count(*) from public.calls c, b where c.caller_id = any(p_users) and c.created_at >= b.st and c.created_at < b.en and c.outcome = 'demo_booked')
    when 'tasks_done' then (select count(*) from public.tasks t, b where t.assignee_id = any(p_users) and t.status = 'completed' and t.completed_at >= b.st and t.completed_at < b.en)
    else (select coalesce(sum((d.kpis->>k.id::text)::numeric), 0) from public.daily_updates d where d.user_id = any(p_users) and d.day between p_from and p_to and d.kpis ? k.id::text) end
$$;

create function public.department_kpis(p_dept text, p_from date default null, p_to date default null, p_user uuid default null)
returns table (id bigint, department_id text, name text, unit text, source text, daily_target numeric, weekly_target numeric, value numeric)
language sql stable security definer set search_path = '' as $$
  select k.id, k.department_id, k.name, k.unit, k.source, k.daily_target, k.weekly_target,
    app.kpi_value(k, case when p_user is not null then array[p_user] else (select coalesce(array_agg(user_id), '{}') from public.user_departments where department_id = k.department_id) end,
      coalesce(p_from, app.today_ist()), coalesce(p_to, coalesce(p_from, app.today_ist())))
  from public.kpi_definitions k
  where app.is_active_user() and k.active and (p_dept is null or k.department_id = p_dept)
    and (p_user is null or exists (select 1 from public.user_departments ud where ud.user_id = p_user and ud.department_id = k.department_id))
  order by k.department_id, k.sort, k.id
$$;

create function public.kpi_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if coalesce((p->>'remove')::boolean, false) then update public.kpi_definitions set active = false where id = (p->>'id')::bigint; return; end if;
  if nullif(btrim(p->>'name'), '') is null then raise exception 'Name the number to track.' using errcode = 'P0001', hint = 'name'; end if;
  if nullif(p->>'id', '') is null then
    insert into public.kpi_definitions (department_id, name, unit, source, daily_target, weekly_target)
    values (p->>'department_id', btrim(p->>'name'), coalesce(btrim(p->>'unit'), ''), coalesce(nullif(p->>'source', ''), 'manual'), nullif(p->>'daily_target', '')::numeric, nullif(p->>'weekly_target', '')::numeric);
  else
    update public.kpi_definitions set name = btrim(p->>'name'), unit = coalesce(btrim(p->>'unit'), ''), daily_target = nullif(p->>'daily_target', '')::numeric,
      weekly_target = nullif(p->>'weekly_target', '')::numeric where id = (p->>'id')::bigint;
  end if;
end $$;

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users on delete cascade,
  department_id text references public.departments on update cascade on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  kpi_id bigint references public.kpi_definitions on delete set null,
  target numeric not null check (target > 0),
  manual_actual numeric, proof_link text,
  period_start date not null, period_end date not null check (period_end >= period_start),
  created_by uuid references public.users on delete set null, created_at timestamptz not null default now(),
  check ((user_id is null) <> (department_id is null))
);
alter table public.goals enable row level security;
revoke all on public.goals from anon, authenticated;

create function public.goals_list(p_user uuid default null, p_department text default null, p_current boolean default true)
returns table (id uuid, title text, user_id uuid, department_id text, kpi_id bigint, kpi_name text, unit text, target numeric, actual numeric, pct int,
  period_start date, period_end date, proof_link text, manual boolean, can_edit boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.title, g.user_id, g.department_id, g.kpi_id, k.name, coalesce(k.unit, ''), g.target, v.actual, least(999, round(100 * v.actual / g.target))::int,
    g.period_start, g.period_end, g.proof_link, k.id is null,
    app.is_admin() or (app.my_role() = 'manager' and ((g.user_id is not null and app.can_see_user(g.user_id) and g.user_id <> auth.uid()) or (g.department_id is not null and app.in_dept(g.department_id))))
  from public.goals g left join public.kpi_definitions k on k.id = g.kpi_id
  cross join lateral (select coalesce(case when k.id is null then g.manual_actual
    else app.kpi_value(k, case when g.user_id is not null then array[g.user_id] else (select coalesce(array_agg(ud.user_id), '{}') from public.user_departments ud where ud.department_id = g.department_id) end,
      g.period_start, least(g.period_end, app.today_ist())) end, 0) actual) v
  where app.is_active_user() and (p_user is null or g.user_id = p_user) and (p_department is null or g.department_id = p_department)
    and (not p_current or g.period_end >= app.today_ist() - 7)
  order by g.period_end desc, g.title
$$;

create function public.goal_save(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare gid uuid; u uuid := nullif(p->>'user_id', '')::uuid; dep text := nullif(p->>'department_id', ''); ps date; pe date; per text := coalesce(nullif(p->>'period', ''), 'week');
begin
  if not (app.is_admin() or (app.my_role() = 'manager' and ((u is not null and app.can_see_user(u) and u <> auth.uid()) or (dep is not null and app.in_dept(dep))))) then
    raise exception 'Only Admin or their manager can set goals.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'title'), '') is null then raise exception 'Name the goal.' using errcode = 'P0001', hint = 'title'; end if;
  if coalesce(nullif(p->>'target', '')::numeric, 0) <= 0 then raise exception 'Set a target above zero.' using errcode = 'P0001', hint = 'target'; end if;
  ps := case per when 'month' then date_trunc('month', app.today_ist())::date else app.today_ist() - (extract(isodow from app.today_ist())::int - 1) end;
  pe := case per when 'month' then (date_trunc('month', app.today_ist()) + interval '1 month - 1 day')::date else ps + 6 end;
  if nullif(p->>'id', '') is null then
    insert into public.goals (user_id, department_id, title, kpi_id, target, period_start, period_end, created_by)
    values (u, dep, btrim(p->>'title'), nullif(p->>'kpi_id', '')::bigint, (p->>'target')::numeric, ps, pe, auth.uid()) returning id into gid;
  else
    update public.goals set title = btrim(p->>'title'), kpi_id = nullif(p->>'kpi_id', '')::bigint, target = (p->>'target')::numeric where id = (p->>'id')::uuid returning id into gid;
  end if;
  if u is not null then perform app.notify(u, 'goal', 'New goal: ' || btrim(p->>'title'), 'Target ' || (p->>'target') || ' by ' || to_char(pe, 'DD Mon'), '/team/' || u, false); end if;
  return gid;
end $$;
create function public.goal_update(p_id uuid, p_actual numeric, p_proof text default null, p_remove boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare g public.goals;
begin
  select * into g from public.goals where id = p_id;
  if g.id is null then raise exception 'Goal not found.' using errcode = 'P0001'; end if;
  if p_remove then
    if not (app.is_admin() or g.created_by = auth.uid()) then raise exception 'Only Admin or the person who set it can remove a goal.' using errcode = '42501'; end if;
    delete from public.goals where id = p_id; return;
  end if;
  if not (app.is_admin() or g.user_id = auth.uid() or (g.user_id is not null and app.can_see_user(g.user_id)) or (g.department_id is not null and app.in_dept(g.department_id))) then
    raise exception 'You cannot update this goal.' using errcode = '42501'; end if;
  if g.kpi_id is not null then raise exception 'This goal counts automatically from the CRM.' using errcode = 'P0001'; end if;
  if nullif(btrim(p_proof), '') is not null and btrim(p_proof) !~* '^https?://' then raise exception 'Proof must be a full link starting with https://' using errcode = 'P0001', hint = 'proof'; end if;
  update public.goals set manual_actual = greatest(0, p_actual), proof_link = coalesce(nullif(btrim(p_proof), ''), proof_link) where id = p_id;
end $$;

---------------------------------------------------------------- daily update for every department (department numbers + dual managers)
drop function public.daily_update_submit(jsonb);
create function public.daily_update_submit(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare prev public.daily_updates; st jsonb := app.day_stats(auth.uid(), app.today_ist()); me public.users; first boolean; a uuid; msg text; k public.kpi_definitions; kp jsonb := '{}'; v text; extra text := '';
begin
  select * into me from public.users where id = auth.uid() and is_active;
  if me.id is null then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'done'), '') is null then raise exception 'Write what you did today.' using errcode = 'P0001', hint = 'done'; end if;
  for k in select d.* from public.kpi_definitions d join public.user_departments ud on ud.department_id = d.department_id and ud.user_id = me.id where d.active and d.source = 'manual' order by d.sort, d.id loop
    v := nullif(btrim(p->'kpis'->>k.id::text), '');
    if v is not null then
      if v !~ '^\d+(\.\d+)?$' then raise exception '% must be a number.', k.name using errcode = 'P0001', hint = 'kpi_' || k.id; end if;
      kp := kp || jsonb_build_object(k.id::text, v::numeric);
      extra := extra || ' · ' || k.name || ' ' || v;
    end if;
  end loop;
  select * into prev from public.daily_updates where user_id = me.id and day = app.today_ist();
  first := prev.id is null;
  insert into public.daily_updates (user_id, done, left_over, blocked, tomorrow, auto_stats, kpis)
  values (me.id, btrim(p->>'done'), nullif(btrim(p->>'left_over'), ''), nullif(btrim(p->>'blocked'), ''), nullif(btrim(p->>'tomorrow'), ''), st, kp)
  on conflict (user_id, day) do update set done = excluded.done, left_over = excluded.left_over, blocked = excluded.blocked, tomorrow = excluded.tomorrow,
    auto_stats = excluded.auto_stats, kpis = excluded.kpis, edited_at = now();
  if first or coalesce(((select value from public.app_settings where key = 'daily_update')->>'notify_edits')::boolean, false) then
    msg := case when app.in_calling() and me.role <> 'admin'
                then 'Calls ' || (st->>'calls') || ' · Connected ' || (st->>'connected') || ' · ' else '' end
      || 'Tasks done ' || (st->>'tasks_done') || extra || E'\nDone: ' || left(btrim(p->>'done'), 300) || E'\nBlocked: ' || coalesce(left(nullif(btrim(p->>'blocked'), ''), 200), 'None');
    for a in select id from public.users where role = 'admin' and is_active and id <> me.id loop
      perform app.notify(a, case when first then 'daily_update' else 'daily_update_edit' end,
        '📋 Daily update' || case when first then '' else ' (edited)' end || ' — ' || me.full_name || coalesce(' (' || me.title || ')', ''), msg, '/updates?person=' || me.id);
    end loop;
    for a in select distinct m from app.managers_of(me.id) m join public.users x on x.id = m where x.role = 'manager' loop
      perform app.notify(a, 'daily_update_team', 'Daily update — ' || me.full_name, msg, '/updates?person=' || me.id, false);
    end loop;
  end if;
  if first then perform app.event('daily_update', 'daily_update', me.id::text,
    (select department_id from public.user_departments where user_id = me.id order by department_id limit 1), me.id, me.full_name || ' sent the daily update'); end if;
  return jsonb_build_object('first', first, 'stats', st);
end $$;

-- Managers see the daily updates of everyone in their solid lines (primary and second manager). Unchanged rule, new lines.
---------------------------------------------------------------- Brain
create function app.tags_text(t text[]) returns text language sql immutable set search_path = '' as $$ select coalesce(array_to_string(t, ' '), '') $$;
create table public.brain_pages (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 200),
  body text not null default '' check (char_length(body) <= 100000),
  section text not null,
  page_type text not null default 'page' check (page_type in ('sop','script','faq','decision','meeting_notes','training','template','link','announcement','page')),
  tags text[] not null default '{}',
  owner_id uuid references public.users on delete set null,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  pinned boolean not null default false,
  start_here text[] not null default '{}',
  link_url text check (link_url is null or link_url ~* '^https?://'),
  version int not null default 1,
  helpful_yes int not null default 0, helpful_no int not null default 0,
  source_meeting_id uuid references public.meetings on delete set null,
  stale_notified_at timestamptz,
  created_by uuid references public.users on delete set null, updated_by uuid references public.users on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), published_at timestamptz,
  search tsvector generated always as (setweight(to_tsvector('simple', coalesce(title, '')), 'A') || setweight(to_tsvector('simple', app.tags_text(tags)), 'B')
    || setweight(to_tsvector('simple', coalesce(body, '')), 'C')) stored
);
create index brain_search_idx on public.brain_pages using gin (search);
create index brain_section_idx on public.brain_pages (section, status);
alter table public.tasks add constraint tasks_brain_fk foreign key (brain_page_id) references public.brain_pages on delete set null;

create table public.brain_versions (
  id bigint generated always as identity primary key,
  page_id uuid not null references public.brain_pages on delete cascade,
  version int,
  title text not null, body text not null, tags text[] not null default '{}',
  editor_id uuid references public.users on delete set null, editor_name text not null,
  change_note text, base_version int,
  status text not null default 'saved' check (status in ('saved','proposed','accepted','rejected')),
  decided_by uuid references public.users on delete set null, decided_note text, decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index brain_versions_page_idx on public.brain_versions (page_id, id desc);
create table public.brain_feedback (page_id uuid not null references public.brain_pages on delete cascade, user_id uuid not null references public.users on delete cascade,
  helpful boolean not null, created_at timestamptz not null default now(), primary key (page_id, user_id));
create table public.brain_questions (
  id uuid primary key default gen_random_uuid(),
  question text not null check (char_length(btrim(question)) between 3 and 500),
  asked_by uuid references public.users on delete set null, asked_by_name text not null,
  status text not null default 'search_only' check (status in ('queued','processing','answered','no_answer','search_only','resolved')),
  context_ids uuid[] not null default '{}', answer text, cited_ids uuid[] not null default '{}',
  answered_page_id uuid references public.brain_pages on delete set null, helpful boolean,
  created_at timestamptz not null default now(), answered_at timestamptz
);
create index brain_questions_status_idx on public.brain_questions (status, created_at);

create function app.brain_section_ok(p text) returns boolean language sql stable security definer set search_path = '' as
$$ select p in ('company','decisions','meetings') or exists (select 1 from public.departments where id = p) $$;
create function app.can_publish_brain(p_section text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (app.is_admin() or (p_section <> 'finance' and (
    (p_section in ('company','decisions','meetings') and app.my_role() = 'manager') or app.can_lead_dept(p_section))))
$$;
create function app.brain_readable(p_status text, p_section text, p_owner uuid, p_creator uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (app.is_admin()
    or (p_status = 'published' and (p_section <> 'finance' or app.in_dept('finance')))
    or (p_status = 'draft' and (p_owner = auth.uid() or p_creator = auth.uid() or app.can_publish_brain(p_section))))
$$;
create function app.can_read_brain(p_id uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.brain_pages b where b.id = p_id and app.brain_readable(b.status, b.section, b.owner_id, b.created_by)) $$;

alter table public.brain_pages enable row level security;
alter table public.brain_versions enable row level security;
alter table public.brain_feedback enable row level security;
alter table public.brain_questions enable row level security;
revoke all on public.brain_pages, public.brain_versions, public.brain_feedback, public.brain_questions from anon, authenticated;
grant select on public.brain_pages, public.brain_versions, public.brain_questions to authenticated;
create policy "read brain pages" on public.brain_pages for select to authenticated using (app.brain_readable(status, section, owner_id, created_by));
create policy "read brain versions" on public.brain_versions for select to authenticated using (app.can_read_brain(page_id) and (status in ('saved','accepted') or editor_id = auth.uid()
  or app.can_publish_brain((select section from public.brain_pages where id = page_id))));
create policy "read own and logged questions" on public.brain_questions for select to authenticated using (app.is_active_user() and (asked_by = auth.uid() or app.my_role() in ('admin','manager')));

create function app.brain_publishers(p_section text) returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from public.users where is_active and removed_at is null and not is_sample and (role = 'admin'
    or (p_section <> 'finance' and (
      (p_section in ('company','decisions','meetings') and role = 'manager')
      or id = (select lead_user_id from public.departments where id = p_section)
      or exists (select 1 from public.user_departments ud where ud.user_id = users.id and ud.department_id = p_section and (ud.can_publish or users.role = 'manager')))))
$$;

create function public.brain_save(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare pg public.brain_pages; sec text := nullif(p->>'section', ''); pub boolean; publish boolean := coalesce((p->>'publish')::boolean, false);
  t text := btrim(coalesce(p->>'title', '')); b text := coalesce(p->>'body', ''); tg text[]; was text; vid bigint; me text := app.actor_name(); u uuid; base int := nullif(p->>'base_version', '')::int;
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if char_length(t) < 2 then raise exception 'Give the page a title.' using errcode = 'P0001', hint = 'title'; end if;
  select coalesce(array_agg(distinct lower(btrim(x))) filter (where btrim(x) <> ''), '{}') into tg from jsonb_array_elements_text(coalesce(p->'tags', '[]')) x;
  if nullif(btrim(p->>'link_url'), '') is not null and btrim(p->>'link_url') !~* '^https?://' then raise exception 'Paste the full link, starting with https://' using errcode = 'P0001', hint = 'link_url'; end if;
  if nullif(p->>'id', '') is null then
    if sec is null or not app.brain_section_ok(sec) then raise exception 'Pick a section.' using errcode = 'P0001', hint = 'section'; end if;
    if sec = 'finance' and not app.is_admin() then raise exception 'Only Admin can add Finance pages.' using errcode = '42501'; end if;
    pub := app.can_publish_brain(sec);
    insert into public.brain_pages (title, body, section, page_type, tags, owner_id, status, link_url, start_here, pinned, created_by, updated_by, published_at)
    values (t, b, sec, coalesce(nullif(p->>'page_type', ''), 'page'), tg, auth.uid(), case when publish and pub then 'published' else 'draft' end, nullif(btrim(p->>'link_url'), ''),
      case when pub then coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'start_here', '[]')) x), '{}') else '{}' end,
      pub and coalesce((p->>'pinned')::boolean, false), auth.uid(), auth.uid(), case when publish and pub then now() end) returning * into pg;
    insert into public.brain_versions (page_id, version, title, body, tags, editor_id, editor_name, change_note) values (pg.id, 1, t, b, tg, auth.uid(), me, coalesce(nullif(btrim(p->>'change_note'), ''), 'First version'));
  else
    select * into pg from public.brain_pages where id = (p->>'id')::uuid;
    was := pg.status;
    if pg.id is null or not app.brain_readable(pg.status, pg.section, pg.owner_id, pg.created_by) then raise exception 'Page not found.' using errcode = 'P0001'; end if;
    if base is not null and base <> pg.version then
      raise exception 'Someone saved a newer version of this page while you were editing. Copy your text, reload the page and add your changes again.' using errcode = 'P0001', hint = 'conflict'; end if;
    sec := coalesce(sec, pg.section);
    if not app.brain_section_ok(sec) then raise exception 'Pick a section.' using errcode = 'P0001', hint = 'section'; end if;
    pub := app.can_publish_brain(pg.section) and app.can_publish_brain(sec);
    if pub or (pg.status = 'draft' and (pg.owner_id = auth.uid() or pg.created_by = auth.uid()) and sec = pg.section) then
      update public.brain_pages set title = t, body = b, tags = tg, section = sec, page_type = coalesce(nullif(p->>'page_type', ''), page_type),
        link_url = nullif(btrim(p->>'link_url'), ''), version = version + 1, updated_by = auth.uid(), updated_at = now(), stale_notified_at = null,
        start_here = case when pub and p ? 'start_here' then coalesce((select array_agg(x) from jsonb_array_elements_text(p->'start_here') x), '{}') else start_here end,
        pinned = case when pub and p ? 'pinned' then (p->>'pinned')::boolean else pinned end,
        status = case when publish and pub then 'published' else status end, published_at = case when publish and pub and status <> 'published' then now() else published_at end
      where id = pg.id returning * into pg;
      insert into public.brain_versions (page_id, version, title, body, tags, editor_id, editor_name, change_note, base_version)
      values (pg.id, pg.version, t, b, tg, auth.uid(), me, nullif(btrim(p->>'change_note'), ''), base);
    else
      if pg.status = 'archived' then raise exception 'This page is archived.' using errcode = 'P0001'; end if;
      insert into public.brain_versions (page_id, title, body, tags, editor_id, editor_name, change_note, base_version, status)
      values (pg.id, t, b, tg, auth.uid(), me, nullif(btrim(p->>'change_note'), ''), pg.version, 'proposed') returning id into vid;
      for u in select x from app.brain_publishers(pg.section) x loop
        perform app.notify(u, 'brain', me || ' suggested an edit: ' || pg.title, nullif(btrim(p->>'change_note'), ''), '/brain/' || pg.id || '?tab=history', false);
      end loop;
      return jsonb_build_object('id', pg.id, 'status', 'proposed', 'version', pg.version);
    end if;
  end if;
  if pg.status = 'published' and was is distinct from 'published' then
    perform app.event('brain_published', 'brain', pg.id::text, case when pg.section in ('company','decisions','meetings') then null else pg.section end, null, me || ' published in Brain: ' || pg.title, pg.section = 'finance');
    for u in select ud.user_id from public.user_departments ud where ud.department_id = pg.section and ud.user_id <> auth.uid() and pg.section <> 'finance' loop
      perform app.notify(u, 'brain', 'New in Brain: ' || pg.title, null, '/brain/' || pg.id, false);
    end loop;
  end if;
  return jsonb_build_object('id', pg.id, 'status', pg.status, 'version', pg.version);
end $$;

create function public.brain_set_status(p_id uuid, p_status text, p_pinned boolean default null) returns void language plpgsql security definer set search_path = '' as $$
declare pg public.brain_pages;
begin
  select * into pg from public.brain_pages where id = p_id;
  if pg.id is null or not app.can_publish_brain(pg.section) then raise exception 'Only the department lead, a Manager or Admin can do this.' using errcode = '42501'; end if;
  if p_status not in ('draft','published','archived') then raise exception 'Unknown status.' using errcode = 'P0001'; end if;
  update public.brain_pages set status = p_status, pinned = coalesce(p_pinned, pinned), updated_at = now(), updated_by = auth.uid(),
    published_at = case when p_status = 'published' and status <> 'published' then now() else published_at end where id = p_id;
  if p_status = 'published' and pg.status <> 'published' then
    perform app.event('brain_published', 'brain', pg.id::text, case when pg.section in ('company','decisions','meetings') then null else pg.section end, null, app.actor_name() || ' published in Brain: ' || pg.title, pg.section = 'finance');
  end if;
end $$;

create function public.brain_decide(p_version bigint, p_accept boolean, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v public.brain_versions; pg public.brain_pages;
begin
  select * into v from public.brain_versions where id = p_version and status = 'proposed';
  if v.id is null then raise exception 'Suggestion not found or already decided.' using errcode = 'P0001'; end if;
  select * into pg from public.brain_pages where id = v.page_id;
  if not app.can_publish_brain(pg.section) then raise exception 'Only the department lead, a Manager or Admin can decide.' using errcode = '42501'; end if;
  if p_accept then
    update public.brain_pages set title = v.title, body = v.body, tags = v.tags, version = version + 1, updated_by = v.editor_id, updated_at = now(), stale_notified_at = null where id = pg.id returning * into pg;
    update public.brain_versions set status = 'accepted', version = pg.version, decided_by = auth.uid(), decided_note = nullif(btrim(p_note), ''), decided_at = now() where id = v.id;
  else
    update public.brain_versions set status = 'rejected', decided_by = auth.uid(), decided_note = nullif(btrim(p_note), ''), decided_at = now() where id = v.id;
  end if;
  perform app.notify(v.editor_id, 'brain', case when p_accept then 'Your edit was published: ' else 'Your edit was not accepted: ' end || pg.title, nullif(btrim(p_note), ''), '/brain/' || pg.id, false);
end $$;

create function public.brain_restore(p_page uuid, p_version int) returns void language plpgsql security definer set search_path = '' as $$
declare pg public.brain_pages; v public.brain_versions;
begin
  select * into pg from public.brain_pages where id = p_page;
  if pg.id is null or not (app.can_publish_brain(pg.section) or (pg.status = 'draft' and (pg.owner_id = auth.uid() or pg.created_by = auth.uid()))) then
    raise exception 'Only the department lead, a Manager or Admin can restore.' using errcode = '42501'; end if;
  select * into v from public.brain_versions where page_id = p_page and version = p_version and status in ('saved','accepted') order by id desc limit 1;
  if v.id is null then raise exception 'Version not found.' using errcode = 'P0001'; end if;
  update public.brain_pages set title = v.title, body = v.body, tags = v.tags, version = version + 1, updated_by = auth.uid(), updated_at = now() where id = p_page returning * into pg;
  insert into public.brain_versions (page_id, version, title, body, tags, editor_id, editor_name, change_note) values (p_page, pg.version, v.title, v.body, v.tags, auth.uid(), app.actor_name(), 'Restored version ' || p_version);
end $$;

create function public.brain_feedback_set(p_page uuid, p_helpful boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_read_brain(p_page) then raise exception 'Page not found.' using errcode = 'P0001'; end if;
  insert into public.brain_feedback (page_id, user_id, helpful) values (p_page, auth.uid(), p_helpful) on conflict (page_id, user_id) do update set helpful = excluded.helpful, created_at = now();
  update public.brain_pages set helpful_yes = (select count(*) from public.brain_feedback where page_id = p_page and helpful),
    helpful_no = (select count(*) from public.brain_feedback where page_id = p_page and not helpful) where id = p_page;
end $$;

-- Instant full-text search. Every word is matched as a prefix ("demo scr" finds "demo script"). Falls back to any-word, then title text.
create function public.brain_search(p_q text, p_section text default null, p_limit int default 20, p_published_only boolean default false)
returns table (id uuid, title text, section text, page_type text, status text, tags text[], snippet text, rank real, updated_at timestamptz, pinned boolean)
language plpgsql stable security definer set search_path = '' as $$
declare words text[]; qa tsquery; qo tsquery; n int := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if not app.is_active_user() then return; end if;
  -- Small common words (English + Hinglish) are ignored, so "what is the fee" searches for "fee".
  select coalesce(array_agg(w), '{}') into words from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(p_q, ''), '[^[:alnum:]\s]+', ' ', 'g')), '\s+')) w
  where char_length(w) >= 2 and w not in ('the','an','is','are','am','was','be','of','for','to','in','on','at','and','or','what','how','who','when','where','why','which','do','does','did',
    'can','could','should','would','will','my','me','we','our','you','your','it','its','this','that','with','from','about','any','there','here','have','has','get','give','tell',
    'please','kya','hai','hain','kaise','kab','kaun','ka','ki','ke','ko','se','me','mein','aur','ya','bhi','toh','kyu','kyun','batao','bataiye');
  if cardinality(words) = 0 then
    return query select b.id, b.title, b.section, b.page_type, b.status, b.tags, left(regexp_replace(b.body, '\s+', ' ', 'g'), 160), 0::real, b.updated_at, b.pinned
      from public.brain_pages b where app.brain_readable(b.status, b.section, b.owner_id, b.created_by) and b.status <> 'archived'
        and (p_section is null or b.section = p_section) and (not p_published_only or b.status = 'published')
      order by b.pinned desc, b.updated_at desc limit n;
    return;
  end if;
  qa := to_tsquery('simple', array_to_string(array(select quote_literal(w) || ':*' from unnest(words) w), ' & '));
  qo := to_tsquery('simple', array_to_string(array(select quote_literal(w) || ':*' from unnest(words) w), ' | '));
  return query
    with hits as (
      select b.*, ts_rank_cd(b.search, qa) * 2 + ts_rank_cd(b.search, qo) as rk from public.brain_pages b
      where app.brain_readable(b.status, b.section, b.owner_id, b.created_by) and b.status <> 'archived'
        and (p_section is null or b.section = p_section) and (not p_published_only or b.status = 'published')
        and (b.search @@ qa or b.search @@ qo or b.title ilike '%' || btrim(p_q) || '%'))
    select h.id, h.title, h.section, h.page_type, h.status, h.tags,
      ts_headline('simple', regexp_replace(h.body, '\s+', ' ', 'g'), qo, 'MaxWords=28,MinWords=10,ShortWord=2,StartSel=[[,StopSel=]],MaxFragments=1'), h.rk::real, h.updated_at, h.pinned
    from hits h order by (h.search @@ qa) desc, h.rk desc, h.updated_at desc limit n;
end $$;

-- Ask Brain: search first; the free server's local AI answers only from those pages, with citations. Otherwise search results, clearly labelled.
create function public.brain_ask(p_q text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare qid uuid; ids uuid[]; online boolean; llm text := coalesce((select value->>'llm_model' from public.app_settings where key = 'note_taker'), ''); st text;
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_q, ''))) < 3 then raise exception 'Type a question.' using errcode = 'P0001', hint = 'q'; end if;
  select coalesce(array_agg(s.id), '{}') into ids from public.brain_search(p_q, null, 5, true) s;
  online := coalesce((select heartbeat_at > now() - interval '3 minutes' from public.worker_state where id = 1), false) and llm <> '';
  st := case when cardinality(ids) = 0 then 'no_answer' when online then 'queued' else 'search_only' end;
  insert into public.brain_questions (question, asked_by, asked_by_name, status, context_ids) values (btrim(p_q), auth.uid(), app.actor_name(), st, ids) returning id into qid;
  return jsonb_build_object('id', qid, 'status', st, 'ai', online);
end $$;
create function public.brain_question_mark(p_id uuid, p_helpful boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.brain_questions set helpful = p_helpful, status = case when not p_helpful and status in ('answered','search_only') then 'no_answer' else status end
  where id = p_id and asked_by = auth.uid();
end $$;
create function public.brain_question_resolve(p_id uuid, p_page uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.brain_questions;
begin
  if app.my_role() not in ('admin','manager') then raise exception 'Only Admin and Managers can resolve questions.' using errcode = '42501'; end if;
  update public.brain_questions set status = 'resolved', answered_page_id = p_page, answered_at = now() where id = p_id returning * into q;
  if q.id is null then raise exception 'Question not found.' using errcode = 'P0001'; end if;
  if p_page is not null then perform app.notify(q.asked_by, 'brain', 'Your question now has an answer in Brain', q.question, '/brain/' || p_page, false); end if;
end $$;
create function public.worker_ask_claim(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.brain_questions;
begin
  perform app.worker_ok(p_token);
  update public.brain_questions set status = 'search_only' where status in ('queued','processing') and created_at < now() - interval '5 minutes';
  select * into q from public.brain_questions where status = 'queued' order by created_at limit 1 for update skip locked;
  if q.id is null then return null; end if;
  update public.brain_questions set status = 'processing' where id = q.id;
  return jsonb_build_object('id', q.id, 'question', q.question,
    'llm_model', (select value->>'llm_model' from public.app_settings where key = 'note_taker'), 'llm_fallback', (select value->>'llm_fallback' from public.app_settings where key = 'note_taker'),
    'pages', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'body', left(b.body, 6000)) order by array_position(q.context_ids, b.id)), '[]')
              from public.brain_pages b where b.id = any(q.context_ids) and b.status = 'published'));
end $$;
create function public.worker_ask_result(p_token text, p_id uuid, p_answered boolean, p_answer text, p_cited uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare q public.brain_questions; ok uuid[];
begin
  perform app.worker_ok(p_token);
  select * into q from public.brain_questions where id = p_id and status = 'processing';
  if q.id is null then return; end if;
  select coalesce(array_agg(c), '{}') into ok from unnest(coalesce(p_cited, '{}')) c where c = any(q.context_ids);
  if p_answered and cardinality(ok) > 0 and nullif(btrim(p_answer), '') is not null then
    update public.brain_questions set status = 'answered', answer = left(btrim(p_answer), 3000), cited_ids = ok, answered_at = now() where id = p_id;
  else
    update public.brain_questions set status = 'no_answer', answered_at = now() where id = p_id;
  end if;
end $$;

-- Note taker output → Brain, one tap. Published in Meeting Notes for Admin/Managers, otherwise a draft for them to publish.
create function public.brain_from_meeting(p_meeting uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.meetings; n public.meeting_notes; b text; pid uuid; t text; who text;
begin
  if not app.can_see_meeting(p_meeting) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  select * into m from public.meetings where id = p_meeting;
  select * into n from public.meeting_notes where meeting_id = p_meeting;
  if n.meeting_id is null or (nullif(btrim(n.summary), '') is null and jsonb_array_length(n.decisions) = 0 and jsonb_array_length(n.discussion) = 0) then
    raise exception 'This meeting has no notes yet. Add notes first.' using errcode = 'P0001'; end if;
  select string_agg(display_name, ', ' order by display_name) into who from public.meeting_attendees where meeting_id = p_meeting;
  t := 'Meeting notes: ' || m.title || ' (' || to_char(coalesce(m.starts_at, m.created_at) at time zone 'Asia/Kolkata', 'DD Mon YYYY') || ')';
  b := '**When:** ' || to_char(coalesce(m.starts_at, m.created_at) at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || E'\n**Who:** ' || coalesce(who, '—') || E'\n\n'
    || case when nullif(btrim(n.summary), '') is not null then E'## Summary\n' || btrim(n.summary) || E'\n\n' else '' end
    || case when jsonb_array_length(n.decisions) > 0 then E'## Decisions\n' || (select string_agg('- ' || x, E'\n') from jsonb_array_elements_text(n.decisions) x) || E'\n\n' else '' end
    || case when jsonb_array_length(n.discussion) > 0 then E'## Discussion\n' || (select string_agg('- ' || x, E'\n') from jsonb_array_elements_text(n.discussion) x) || E'\n\n' else '' end
    || case when jsonb_array_length(n.open_questions) > 0 then E'## Open questions\n' || (select string_agg('- ' || x, E'\n') from jsonb_array_elements_text(n.open_questions) x) || E'\n' else '' end;
  select id into pid from public.brain_pages where source_meeting_id = p_meeting and status <> 'archived' limit 1;
  if pid is null then
    pid := (public.brain_save(jsonb_build_object('title', left(t, 200), 'body', b, 'section', 'meetings', 'page_type', 'meeting_notes', 'publish', true, 'change_note', 'Saved from the meeting page'))->>'id')::uuid;
    update public.brain_pages set source_meeting_id = p_meeting where id = pid;
  else
    perform public.brain_save(jsonb_build_object('id', pid, 'title', left(t, 200), 'body', b, 'publish', true, 'change_note', 'Updated from the meeting page'));
  end if;
  return pid;
end $$;

-- Start here: published pages for everyone or for the new member's departments become "Read" tasks (once).
create function app.onboarding_assign(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
declare pg record; dep text;
begin
  select department_id into dep from public.user_departments where user_id = p_user order by department_id limit 1;
  for pg in select b.id, b.title from public.brain_pages b where b.status = 'published' and (b.start_here && (array['everyone'] || array(select department_id from public.user_departments where user_id = p_user)))
            order by b.pinned desc, b.title loop
    insert into public.tasks (title, type, assignee_id, assigner_id, priority, due_at, approval_status, source_type, department_id, brain_page_id)
    values (left('Read: ' || pg.title, 200), 'Other', p_user, null, 'normal', ((app.today_ist() + 3)::timestamp + time '18:00') at time zone 'Asia/Kolkata', 'not_required', 'system', dep, pg.id);
  end loop;
  update public.users set onboarded_at = now() where id = p_user;
  perform app.notify(p_user, 'task', 'Welcome to NaukriSala! Your Start here reading list is in Tasks', 'Also book a short intro call with Abhigyan from Schedule.', '/tasks', false);
end $$;

---------------------------------------------------------------- Schedule a call with Abhigyan
insert into public.app_settings (key, value) values ('founder_calls', jsonb_build_object(
  'founder_id', (select id from public.users where role = 'admin' and is_active and not is_sample order by created_at limit 1),
  'slot_minutes', 30, 'buffer_minutes', 10, 'min_notice_hours', 2, 'max_advance_days', 14, 'max_active_per_member', 2, 'max_per_day', 6, 'approval', 'auto',
  'windows', jsonb_build_object('1', '[["15:00","17:30"],["21:00","23:30"]]'::jsonb, '2', '[["15:00","17:30"],["21:00","23:30"]]'::jsonb, '3', '[["15:00","17:30"],["21:00","23:30"]]'::jsonb,
    '4', '[["15:00","17:30"],["21:00","23:30"]]'::jsonb, '5', '[["15:00","17:30"],["21:00","23:30"]]'::jsonb, '6', '[["15:00","17:30"],["21:00","23:30"]]'::jsonb, '7', '[]'::jsonb)))
on conflict (key) do nothing;

create table public.founder_blocks (
  id bigint generated always as identity primary key,
  starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at),
  reason text, created_by uuid references public.users on delete set null, created_at timestamptz not null default now()
);
create table public.founder_calls (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.users on delete cascade,
  admin_id uuid not null references public.users on delete cascade,
  starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at),
  topic_type text not null check (topic_type in ('decision','help','update','idea','personal')),
  agenda text not null check (char_length(btrim(agenda)) between 20 and 2000),
  linked_task_id uuid references public.tasks on delete set null,
  status text not null check (status in ('pending','confirmed','declined','cancelled','completed','no_show','expired')),
  is_urgent boolean not null default false,
  meet_link text, link_kind text check (link_kind in ('google_meet','jitsi')), calendar_event_id text,
  meeting_id uuid references public.meetings on delete set null, note_taker_on boolean not null default true,
  outcome_type text check (outcome_type in ('decision','next_steps','no_decision')), outcome text, outcome_at timestamptz,
  cancel_reason text, cancelled_by uuid references public.users on delete set null, decline_reason text,
  reschedule_count int not null default 0, history jsonb not null default '[]',
  reminded_60 timestamptz, reminded_10 timestamptz, outcome_reminded timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint founder_calls_no_overlap exclude using gist (admin_id with =, tstzrange(starts_at, ends_at) with &&) where (status in ('pending','confirmed'))
);
create index founder_calls_member_idx on public.founder_calls (member_id, starts_at desc);
create index founder_calls_time_idx on public.founder_calls (starts_at) where status in ('pending','confirmed');
alter table public.founder_calls enable row level security;
alter table public.founder_blocks enable row level security;
revoke all on public.founder_calls, public.founder_blocks from anon, authenticated;
grant select on public.founder_calls, public.founder_blocks to authenticated;
create policy "own calls, Admin all" on public.founder_calls for select to authenticated using (app.is_active_user() and (member_id = auth.uid() or app.is_admin()));
create policy "Admin reads blocks" on public.founder_blocks for select to authenticated using (app.is_admin());

create function app.founder_settings() returns jsonb language sql stable security definer set search_path = '' as $$
  select v || jsonb_build_object('founder_id', coalesce(nullif(v->>'founder_id', ''), (select id::text from public.users where role = 'admin' and is_active and not is_sample order by created_at limit 1)))
  from (select coalesce((select value from public.app_settings where key = 'founder_calls'), '{}') v) s
$$;
create function public.founder_public() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.is_active_user() then (select s - 'founder_id' || jsonb_build_object('founder_id', s->>'founder_id', 'founder_name', (select full_name from public.users where id = (s->>'founder_id')::uuid),
    'is_founder', (s->>'founder_id')::uuid = auth.uid()) from (select app.founder_settings() s) x) end
$$;
-- Ciphertext only: the Google token can be opened only by the CRM server (key from GOOGLE_CLIENT_SECRET). Used to hide busy times while anyone books.
create function public.google_sealed_for_booking() returns jsonb language sql stable security definer set search_path = '' as
$$ select case when app.is_active_user() then (select jsonb_build_object('enc', enc_refresh, 'scopes', scopes, 'email', email) from app.google_account where id = 1) end $$;

create function public.founder_slots(p_from date default null, p_days int default 14, p_ignore uuid default null) returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare s jsonb := app.founder_settings(); d date; w jsonb; t timestamptz; len int; buf int; fid uuid; last date; win_end timestamptz;
begin
  if not app.is_active_user() then return; end if;
  len := (s->>'slot_minutes')::int; buf := (s->>'buffer_minutes')::int; fid := (s->>'founder_id')::uuid;
  d := greatest(coalesce(p_from, app.today_ist()), app.today_ist());
  last := least(d + greatest(coalesce(p_days, 14), 1) - 1, app.today_ist() + (s->>'max_advance_days')::int);
  while d <= last loop
    if (select count(*) from public.founder_calls c where c.admin_id = fid and c.status in ('pending','confirmed') and (c.starts_at at time zone 'Asia/Kolkata')::date = d and c.id is distinct from p_ignore) < (s->>'max_per_day')::int then
      for w in select x from jsonb_array_elements(coalesce(s->'windows'->(extract(isodow from d)::int::text), '[]')) x loop
        t := (d + (w->>0)::time) at time zone 'Asia/Kolkata'; win_end := (d + (w->>1)::time) at time zone 'Asia/Kolkata';
        while t + make_interval(mins => len) <= win_end loop
          if t >= now() + make_interval(hours => (s->>'min_notice_hours')::int)
             and not exists (select 1 from public.founder_calls c where c.admin_id = fid and c.status in ('pending','confirmed') and c.id is distinct from p_ignore
                and tstzrange(c.starts_at - make_interval(mins => buf), c.ends_at + make_interval(mins => buf)) && tstzrange(t, t + make_interval(mins => len)))
             and not exists (select 1 from public.founder_blocks b where tstzrange(b.starts_at, b.ends_at) && tstzrange(t, t + make_interval(mins => len))) then
            starts_at := t; ends_at := t + make_interval(mins => len); return next;
          end if;
          t := t + interval '30 minutes';
        end loop;
      end loop;
    end if;
    d := d + 1;
  end loop;
end $$;

-- In-app + WhatsApp, also to yourself (booking confirmations).
create function app.notify_any(p_user uuid, p_kind text, p_title text, p_body text default null, p_link text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare nid bigint;
begin
  if p_user is null or not exists (select 1 from public.users where id = p_user and is_active and removed_at is null) then return; end if;
  insert into public.notifications (user_id, kind, title, body, link) values (p_user, p_kind, p_title, p_body, p_link) returning id into nid;
  perform app.wa_enqueue(p_user, p_kind, p_title || coalesce(E'\n' || p_body, ''), p_link, 'n:' || nid, true);
end $$;
create function app.ist_when(t timestamptz) returns text language sql stable set search_path = '' as $$ select to_char(t at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM') $$;
create function app.topic_label(t text) returns text language sql immutable set search_path = '' as $$
  select case t when 'decision' then 'Decision needed' when 'help' then 'Help / blocked' when 'update' then 'Update' when 'idea' then 'Idea' else 'Personal' end $$;

create function app.founder_call_confirmed(p_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.founder_calls; mid uuid; mem text; fnd text;
begin
  select * into c from public.founder_calls where id = p_id;
  mem := app.uname(c.member_id); fnd := app.uname(c.admin_id);
  if c.meeting_id is null then
    insert into public.meetings (title, platform, link, starts_at, ends_at, organiser_id, visibility, bot_status, created_by)
    values (left('Call: ' || mem || ' × ' || split_part(fnd, ' ', 1), 200), 'jitsi', c.meet_link, c.starts_at, c.ends_at, c.admin_id, 'attendees',
      case when c.note_taker_on then coalesce(app.bot_start_status(false, null), 'not_connected') else 'skipped' end, c.member_id) returning id into mid;
    insert into public.meeting_attendees (meeting_id, user_id, display_name, email) select mid, u.id, u.full_name, u.email from public.users u where u.id in (c.member_id, c.admin_id);
    insert into public.meeting_notes (meeting_id) values (mid);
    update public.founder_calls set meeting_id = mid where id = p_id;
  end if;
  perform app.notify_any(c.admin_id, 'founder_call', '📞 ' || mem || ' booked a call: ' || app.ist_when(c.starts_at), app.topic_label(c.topic_type) || ' — ' || left(c.agenda, 200), '/schedule?call=' || c.id);
  perform app.notify_any(c.member_id, 'founder_call', '✅ Call with ' || split_part(fnd, ' ', 1) || ' confirmed: ' || app.ist_when(c.starts_at), 'The meeting link is on the Schedule page.', '/schedule?call=' || c.id);
  perform app.event('founder_call', 'founder_call', c.id::text, null, c.member_id, mem || ' booked a call with ' || split_part(fnd, ' ', 1), true);
  return coalesce(mid, c.meeting_id);
end $$;

create function public.founder_call_book(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s jsonb := app.founder_settings(); fid uuid; st timestamptz := nullif(p->>'starts_at', '')::timestamptz; len int; urgent boolean := coalesce((p->>'urgent')::boolean, false);
  stat text; c public.founder_calls; noshows int; tid uuid := nullif(p->>'linked_task_id', '')::uuid; mid uuid;
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  fid := (s->>'founder_id')::uuid; len := (s->>'slot_minutes')::int;
  if fid is null then raise exception 'Booking is not set up yet.' using errcode = 'P0001'; end if;
  if fid = auth.uid() then raise exception 'You cannot book a call with yourself. Use Block time instead.' using errcode = 'P0001'; end if;
  if st is null then raise exception 'Pick a time.' using errcode = 'P0001', hint = 'slot'; end if;
  if coalesce(p->>'topic_type', '') not in ('decision','help','update','idea','personal') then raise exception 'Pick what the call is about.' using errcode = 'P0001', hint = 'topic_type'; end if;
  if char_length(btrim(coalesce(p->>'agenda', ''))) < 20 then raise exception 'Write the agenda in at least 20 characters: what you need decided or help with.' using errcode = 'P0001', hint = 'agenda'; end if;
  if tid is not null and not app.can_see_task(tid) then raise exception 'Task not found.' using errcode = 'P0001', hint = 'linked_task_id'; end if;
  perform pg_advisory_xact_lock(727101);
  if (select count(*) from public.founder_calls where member_id = auth.uid() and status in ('pending','confirmed') and ends_at > now()) >= (s->>'max_active_per_member')::int then
    raise exception 'You already have % upcoming calls booked. Finish or cancel one first.', (s->>'max_active_per_member') using errcode = 'P0001', hint = 'slot'; end if;
  if urgent then
    if char_length(btrim(coalesce(p->>'urgent_reason', ''))) < 5 then raise exception 'Say why this is urgent.' using errcode = 'P0001', hint = 'urgent_reason'; end if;
    if st < now() + interval '30 minutes' or st > now() + interval '14 days' then raise exception 'Pick a time between 30 minutes and 14 days from now.' using errcode = 'P0001', hint = 'slot'; end if;
  elsif not exists (select 1 from public.founder_slots((st at time zone 'Asia/Kolkata')::date, 1) f where f.starts_at = st) then
    raise exception 'This time is no longer free. Pick another slot.' using errcode = 'P0001', hint = 'slot';
  end if;
  select count(*) into noshows from public.founder_calls where member_id = auth.uid() and status = 'no_show' and starts_at > now() - interval '30 days';
  stat := case when urgent or s->>'approval' = 'approve' or noshows >= 2 then 'pending' else 'confirmed' end;
  begin
    insert into public.founder_calls (member_id, admin_id, starts_at, ends_at, topic_type, agenda, linked_task_id, status, is_urgent, note_taker_on, history)
    values (auth.uid(), fid, st, st + make_interval(mins => len), p->>'topic_type', btrim(p->>'agenda') || case when urgent then E'\n\nUrgent because: ' || btrim(p->>'urgent_reason') else '' end,
      tid, stat, urgent, coalesce((p->>'note_taker_on')::boolean, true), jsonb_build_array(jsonb_build_object('at', now(), 'by', app.actor_name(), 'what', 'booked', 'to', st)))
    returning * into c;
  exception when exclusion_violation then
    raise exception 'This slot was just booked by someone else. Pick another.' using errcode = 'P0001', hint = 'slot';
  end;
  if stat = 'confirmed' then mid := app.founder_call_confirmed(c.id);
  else
    perform app.notify_any(fid, 'founder_call', '🕐 Call request from ' || app.actor_name() || ': ' || app.ist_when(st) || case when urgent then ' (urgent)' else '' end,
      app.topic_label(c.topic_type) || ' — ' || left(c.agenda, 200), '/schedule?call=' || c.id);
    perform app.notify_any(auth.uid(), 'founder_call', 'Call request sent: ' || app.ist_when(st), 'Waiting for ' || split_part(app.uname(fid), ' ', 1) || '''s approval. It expires in 12 hours.', '/schedule?call=' || c.id);
  end if;
  return jsonb_build_object('id', c.id, 'status', stat, 'meeting_id', mid, 'starts_at', st, 'ends_at', c.ends_at);
end $$;

create function public.founder_call_set_link(p_id uuid, p_link text, p_event_id text default null, p_kind text default 'jitsi') returns void language plpgsql security definer set search_path = '' as $$
declare c public.founder_calls;
begin
  select * into c from public.founder_calls where id = p_id;
  if c.id is null or not (c.member_id = auth.uid() or app.is_admin()) then raise exception 'Call not found.' using errcode = 'P0001'; end if;
  if p_link is not null and p_link !~* '^https://' then raise exception 'The meeting link must start with https://' using errcode = 'P0001'; end if;
  update public.founder_calls set meet_link = p_link, calendar_event_id = coalesce(p_event_id, calendar_event_id), link_kind = p_kind, updated_at = now() where id = p_id;
  update public.meetings set link = p_link, platform = case when p_kind = 'google_meet' then 'google_meet' else 'jitsi' end, calendar_event_id = coalesce(p_event_id, calendar_event_id) where id = c.meeting_id;
end $$;

create function public.founder_call_decide(p_id uuid, p_approve boolean, p_reason text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.founder_calls; alts text; mid uuid;
begin
  perform app.require_admin();
  select * into c from public.founder_calls where id = p_id and status = 'pending';
  if c.id is null then raise exception 'Request not found or already decided.' using errcode = 'P0001'; end if;
  if p_approve then
    update public.founder_calls set status = 'confirmed', updated_at = now() where id = p_id;
    mid := app.founder_call_confirmed(p_id);
  else
    if nullif(btrim(p_reason), '') is null then raise exception 'Say why, so they can rebook well.' using errcode = 'P0001', hint = 'reason'; end if;
    select string_agg(app.ist_when(f.starts_at), ' · ') into alts from (select s.starts_at from public.founder_slots(null, 14, p_id) s limit 3) f;
    update public.founder_calls set status = 'declined', decline_reason = btrim(p_reason), updated_at = now() where id = p_id;
    perform app.notify_any(c.member_id, 'founder_call', 'Call request declined: ' || app.ist_when(c.starts_at), btrim(p_reason) || coalesce(E'\nFree slots: ' || alts, ''), '/schedule');
  end if;
  return jsonb_build_object('meeting_id', mid);
end $$;

create function public.founder_call_reschedule(p_id uuid, p_starts_at timestamptz, p_reason text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.founder_calls; s jsonb := app.founder_settings(); len int; other uuid; who text := app.actor_name();
begin
  select * into c from public.founder_calls where id = p_id;
  if c.id is null or not (c.member_id = auth.uid() or app.is_admin()) then raise exception 'Call not found.' using errcode = 'P0001'; end if;
  if c.status not in ('pending','confirmed') or c.starts_at < now() then raise exception 'Only upcoming calls can be moved.' using errcode = 'P0001'; end if;
  len := (s->>'slot_minutes')::int;
  perform pg_advisory_xact_lock(727101);
  if app.is_admin() then
    if p_starts_at < now() or exists (select 1 from public.founder_calls x where x.admin_id = c.admin_id and x.id <> p_id and x.status in ('pending','confirmed')
        and tstzrange(x.starts_at, x.ends_at) && tstzrange(p_starts_at, p_starts_at + make_interval(mins => len))) then
      raise exception 'That time is taken. Pick another.' using errcode = 'P0001', hint = 'slot'; end if;
  elsif not exists (select 1 from public.founder_slots((p_starts_at at time zone 'Asia/Kolkata')::date, 1, p_id) f where f.starts_at = p_starts_at) then
    raise exception 'This time is no longer free. Pick another slot.' using errcode = 'P0001', hint = 'slot';
  end if;
  begin
    update public.founder_calls set starts_at = p_starts_at, ends_at = p_starts_at + make_interval(mins => len), reschedule_count = reschedule_count + 1, updated_at = now(),
      reminded_60 = null, reminded_10 = null,
      history = history || jsonb_build_array(jsonb_build_object('at', now(), 'by', who, 'what', 'moved', 'from', c.starts_at, 'to', p_starts_at, 'reason', nullif(btrim(p_reason), '')))
    where id = p_id returning * into c;
  exception when exclusion_violation then raise exception 'That time was just booked. Pick another.' using errcode = 'P0001', hint = 'slot';
  end;
  update public.meetings set starts_at = c.starts_at, ends_at = c.ends_at where id = c.meeting_id;
  other := case when auth.uid() = c.member_id then c.admin_id else c.member_id end;
  perform app.notify_any(other, 'founder_call', '🔁 Call moved to ' || app.ist_when(c.starts_at), 'By ' || who || coalesce('. Reason: ' || nullif(btrim(p_reason), ''), ''), '/schedule?call=' || c.id);
  return jsonb_build_object('starts_at', c.starts_at, 'ends_at', c.ends_at, 'event_id', c.calendar_event_id);
end $$;

create function public.founder_call_cancel(p_id uuid, p_reason text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.founder_calls; other uuid; who text := app.actor_name();
begin
  select * into c from public.founder_calls where id = p_id;
  if c.id is null or not (c.member_id = auth.uid() or app.is_admin()) then raise exception 'Call not found.' using errcode = 'P0001'; end if;
  if c.status not in ('pending','confirmed') then raise exception 'This call is not upcoming.' using errcode = 'P0001'; end if;
  if app.is_admin() and auth.uid() <> c.member_id and nullif(btrim(p_reason), '') is null then raise exception 'Say why you are cancelling.' using errcode = 'P0001', hint = 'reason'; end if;
  update public.founder_calls set status = 'cancelled', cancel_reason = nullif(btrim(p_reason), ''), cancelled_by = auth.uid(), updated_at = now(),
    history = history || jsonb_build_array(jsonb_build_object('at', now(), 'by', who, 'what', 'cancelled', 'reason', nullif(btrim(p_reason), ''))) where id = p_id;
  update public.meetings set status = 'cancelled' where id = c.meeting_id;
  other := case when auth.uid() = c.member_id then c.admin_id else c.member_id end;
  perform app.notify_any(other, 'founder_call', '❌ Call cancelled: ' || app.ist_when(c.starts_at), 'By ' || who || coalesce('. Reason: ' || nullif(btrim(p_reason), ''), ''), '/schedule');
  return jsonb_build_object('event_id', c.calendar_event_id);
end $$;

create function public.founder_call_no_show(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.founder_calls;
begin
  perform app.require_admin();
  update public.founder_calls set status = 'no_show', updated_at = now() where id = p_id and status = 'confirmed' and starts_at < now() returning * into c;
  if c.id is null then raise exception 'You can mark a no-show only after the call time.' using errcode = 'P0001'; end if;
  perform app.notify_any(c.member_id, 'founder_call', 'Marked as no-show: call on ' || app.ist_when(c.starts_at), 'After 2 no-shows in 30 days, new bookings need approval.', '/schedule');
end $$;

create function public.founder_call_outcome(p_id uuid, p_type text, p_text text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.founder_calls;
begin
  select * into c from public.founder_calls where id = p_id;
  if c.id is null or not (c.member_id = auth.uid() or app.is_admin()) then raise exception 'Call not found.' using errcode = 'P0001'; end if;
  if c.status not in ('confirmed','completed') or c.starts_at > now() + interval '10 minutes' then raise exception 'Add the outcome once the call has started.' using errcode = 'P0001'; end if;
  if p_type not in ('decision','next_steps','no_decision') then raise exception 'Pick an outcome.' using errcode = 'P0001', hint = 'outcome_type'; end if;
  if p_type <> 'no_decision' and char_length(btrim(coalesce(p_text, ''))) < 5 then raise exception 'Write the decision or next steps.' using errcode = 'P0001', hint = 'outcome'; end if;
  update public.founder_calls set outcome_type = p_type, outcome = nullif(btrim(p_text), ''), outcome_at = now(), status = 'completed', updated_at = now() where id = p_id;
  update public.meetings set status = 'ready' where id = c.meeting_id and status in ('scheduled','cancelled');
  perform app.notify_any(case when auth.uid() = c.member_id then c.admin_id else c.member_id end, 'founder_call_outcome', 'Call outcome saved: ' || app.ist_when(c.starts_at),
    case p_type when 'decision' then 'Decision: ' when 'next_steps' then 'Next steps: ' else 'No decision. ' end || coalesce(left(btrim(p_text), 300), ''), '/schedule?call=' || c.id);
end $$;

create function public.founder_settings_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare k text; w jsonb; s jsonb := app.founder_settings();
begin
  perform app.require_admin();
  if coalesce((p->>'slot_minutes')::int, 0) not in (15, 30, 60) then raise exception 'Call length must be 15, 30 or 60 minutes.' using errcode = 'P0001', hint = 'slot_minutes'; end if;
  if (p->>'buffer_minutes')::int not between 0 and 60 or (p->>'min_notice_hours')::int not between 0 and 72 or (p->>'max_advance_days')::int not between 1 and 60
     or (p->>'max_active_per_member')::int not between 1 and 10 or (p->>'max_per_day')::int not between 1 and 20 then
    raise exception 'Check the numbers: buffer 0–60 min, notice 0–72 hours, up to 60 days ahead, 1–10 per member, 1–20 per day.' using errcode = 'P0001'; end if;
  if p->>'approval' not in ('auto','approve') then raise exception 'Pick an approval mode.' using errcode = 'P0001', hint = 'approval'; end if;
  for k in select generate_series(1, 7)::text loop
    for w in select x from jsonb_array_elements(coalesce(p->'windows'->k, '[]')) x loop
      if w->>0 !~ '^\d{2}:\d{2}$' or w->>1 !~ '^\d{2}:\d{2}$' or (w->>0)::time >= (w->>1)::time then
        raise exception 'Each time window needs a start before its end.' using errcode = 'P0001', hint = 'windows'; end if;
    end loop;
  end loop;
  update public.app_settings set value = jsonb_build_object('founder_id', s->>'founder_id', 'slot_minutes', (p->>'slot_minutes')::int, 'buffer_minutes', (p->>'buffer_minutes')::int,
    'min_notice_hours', (p->>'min_notice_hours')::int, 'max_advance_days', (p->>'max_advance_days')::int, 'max_active_per_member', (p->>'max_active_per_member')::int,
    'max_per_day', (p->>'max_per_day')::int, 'approval', p->>'approval', 'windows', p->'windows'), updated_at = now() where key = 'founder_calls';
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes) values (auth.uid(), app.actor_name(), 'founder_call_settings', 'setting', 'founder_calls', 'Call booking', p);
end $$;
create function public.founder_block(p_starts timestamptz, p_ends timestamptz, p_reason text default null, p_remove bigint default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_remove is not null then delete from public.founder_blocks where id = p_remove; return; end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'The end must be after the start.' using errcode = 'P0001', hint = 'ends'; end if;
  insert into public.founder_blocks (starts_at, ends_at, reason, created_by) values (p_starts, p_ends, nullif(btrim(p_reason), ''), auth.uid());
end $$;

---------------------------------------------------------------- the 5-minute tick: call reminders, expiries, blocked >24h, Brain timeouts, Monday summaries
create function app.workspace_tick() returns void language plpgsql security definer set search_path = '' as $$
declare c record; t record; m uuid; wk text := to_char(now() at time zone 'Asia/Kolkata', 'IYYY-IW'); sent jsonb := coalesce((select value from public.app_settings where key = 'weekly_sent'), '{}');
  ls date; le date; top text; stuck text; miss text; u record; tp record;
begin
  for c in select * from public.founder_calls where status = 'confirmed' and reminded_60 is null and starts_at > now() + interval '12 minutes' and starts_at <= now() + interval '60 minutes' loop
    perform app.notify_any(c.member_id, 'founder_call_reminder', '⏰ Call with ' || split_part(app.uname(c.admin_id), ' ', 1) || ' in 1 hour (' || to_char(c.starts_at at time zone 'Asia/Kolkata', 'HH12:MI AM') || ')', c.meet_link, '/schedule?call=' || c.id);
    perform app.notify_any(c.admin_id, 'founder_call_reminder', '⏰ Call with ' || app.uname(c.member_id) || ' in 1 hour (' || to_char(c.starts_at at time zone 'Asia/Kolkata', 'HH12:MI AM') || ')', app.topic_label(c.topic_type) || ' — ' || left(c.agenda, 150), '/schedule?call=' || c.id);
    update public.founder_calls set reminded_60 = now() where id = c.id;
  end loop;
  for c in select * from public.founder_calls where status = 'confirmed' and reminded_10 is null and starts_at > now() - interval '2 minutes' and starts_at <= now() + interval '12 minutes' loop
    perform app.notify_any(c.member_id, 'founder_call_reminder', '⏰ Your call with ' || split_part(app.uname(c.admin_id), ' ', 1) || ' starts in 10 minutes', c.meet_link, '/schedule?call=' || c.id);
    perform app.notify_any(c.admin_id, 'founder_call_reminder', '⏰ Call with ' || app.uname(c.member_id) || ' starts in 10 minutes', c.meet_link, '/schedule?call=' || c.id);
    update public.founder_calls set reminded_10 = now(), reminded_60 = coalesce(reminded_60, now()) where id = c.id;
  end loop;
  for c in select * from public.founder_calls where status = 'pending' and (created_at < now() - interval '12 hours' or starts_at < now()) loop
    update public.founder_calls set status = 'expired', updated_at = now() where id = c.id;
    perform app.notify_any(c.member_id, 'founder_call', 'Call request expired: ' || app.ist_when(c.starts_at), 'It was not approved in time. Please book another slot.', '/schedule');
  end loop;
  for c in select * from public.founder_calls where status = 'confirmed' and outcome_type is null and outcome_reminded is null and ends_at < now() - interval '24 hours' loop
    perform app.notify_any(c.member_id, 'founder_call_outcome', 'Add the outcome of your call with ' || split_part(app.uname(c.admin_id), ' ', 1), 'What was decided, or the next steps.', '/schedule?call=' || c.id);
    update public.founder_calls set outcome_reminded = now() where id = c.id;
  end loop;

  for t in select * from public.tasks where status = 'blocked' and blocked_at < now() - interval '24 hours' and blocked_escalated_at is null and approval_status in ('not_required','approved') and not is_sample loop
    for m in select distinct x from (select app.managers_of(t.assignee_id) x union select id from public.users where role = 'admin' and is_active and removed_at is null) y where x is not null and x <> t.assignee_id loop
      perform app.notify_any(m, 'blocked_escalation', '🚧 Blocked over 24 hours: ' || case when t.is_private then 'a private task' else t.title end, app.uname(t.assignee_id) || coalesce(': ' || t.block_reason, ''), '/team/' || t.assignee_id);
    end loop;
    update public.tasks set blocked_escalated_at = now() where id = t.id;
  end loop;

  update public.brain_questions set status = 'search_only' where status in ('queued','processing') and created_at < now() - interval '5 minutes';

  if extract(isodow from now() at time zone 'Asia/Kolkata') = 1 and (now() at time zone 'Asia/Kolkata')::time >= '09:00' and coalesce(sent->>'week', '') <> wk then
    le := app.today_ist() - 2; ls := le - 5;
    select string_agg(full_name || ' (' || done || ')', ', ') into top from (select full_name, done from public.team_progress(ls, le) where done > 0 order by done desc limit 3) a;
    select string_agg(full_name, ', ') into stuck from public.team_progress() where overdue_24 > 0 or blocked_24 > 0;
    select string_agg(x.full_name || ' ' || x.n, ', ') into miss from (select u.full_name, count(*) n from public.users u cross join generate_series(ls, le, interval '1 day') g(d)
      where u.is_active and u.removed_at is null and not u.is_sample and u.role <> 'admin' and extract(isodow from g.d) <> 7 and g.d::date >= (u.created_at at time zone 'Asia/Kolkata')::date
        and not exists (select 1 from public.daily_updates d where d.user_id = u.id and d.day = g.d::date) group by u.full_name order by 2 desc) x;
    for u in select id from public.users where role = 'admin' and is_active and removed_at is null loop
      perform app.notify_any(u.id, 'weekly_summary', '📊 Last week at NaukriSala',
        'Top: ' || coalesce(top, 'no tasks finished') || E'\nStuck: ' || coalesce(stuck, 'nobody') || E'\nMissing updates (days): ' || coalesce(miss, 'none'), '/people?tab=progress&range=last_week');
    end loop;
    for tp in select * from public.team_progress(ls, le) where role <> 'admin' loop
      insert into public.notifications (user_id, kind, title, body, link) values (tp.id, 'weekly_summary', 'Your week: ' || tp.done || ' tasks done',
        'Daily update streak: ' || tp.streak || ' days' || case when tp.overdue > 0 then ' · ' || tp.overdue || ' overdue now' else '' end, '/team/' || tp.id);
    end loop;
    for t in select b.id, b.title, coalesce(b.owner_id, (select id from public.users where role = 'admin' and is_active order by created_at limit 1)) who from public.brain_pages b
             where b.status = 'published' and b.updated_at < now() - interval '90 days' and (b.stale_notified_at is null or b.stale_notified_at < now() - interval '30 days') loop
      insert into public.notifications (user_id, kind, title, body, link) values (t.who, 'brain', 'Brain page not updated in 90 days: ' || t.title, 'Check it is still correct.', '/brain/' || t.id);
      update public.brain_pages set stale_notified_at = now() where id = t.id;
    end loop;
    insert into public.app_settings (key, value) values ('weekly_sent', jsonb_build_object('week', wk)) on conflict (key) do update set value = excluded.value;
  end if;
end $$;
do $$ begin
  perform cron.schedule('naukrisala-workspace-tick', '*/5 * * * *', 'select app.workspace_tick()');
exception when others then raise notice 'pg_cron not available here: %', sqlerrm;
end $$;

-- New WhatsApp events (switched on), so the Admin can turn each off in Settings → WhatsApp.
update public.app_settings set value = jsonb_set(value, '{events}', coalesce(value->'events', '{}') || jsonb_build_object('founder_call', true, 'founder_call_reminder', true,
  'founder_call_outcome', true, 'announcement', true, 'mention', true, 'blocked_escalation', true, 'weekly_summary', true, 'goal', false, 'brain', false, 'comment', false, 'feedback', false))
where key = 'whatsapp';

---------------------------------------------------------------- seed: hierarchy (Admin can edit everything later), KPIs, planned roles, Brain drafts
create function app.seed_person(p_login text, p_name text, p_role public.user_role, p_manager uuid, p_title text) returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid; e text := lower(p_login) || '@login.naukrisala-crm.in';
begin
  select id into uid from public.users where removed_at is null and (lower(email) = e or lower(btrim(full_name)) = lower(p_name) or lower(btrim(full_name)) = lower(p_login)) order by created_at limit 1;
  if uid is null then
    uid := app.new_login(e, encode(extensions.gen_random_bytes(18), 'base64'));       -- unknown password: Admin uses "Get login" to hand it over
    insert into public.users (id, full_name, email, role, manager_id, title, must_change_password) values (uid, p_name, e, p_role, p_manager, p_title, true);
  else
    update public.users set title = coalesce(title, p_title), full_name = case when full_name = lower(full_name) then initcap(full_name) else full_name end where id = uid;
  end if;
  return uid;
end $$;
create function app.seed_dept(p_user uuid, p_dept text, p_lead boolean) returns void language sql security definer set search_path = '' as $$
  insert into public.user_departments (user_id, department_id, can_publish) values (p_user, p_dept, p_lead) on conflict (user_id, department_id) do update set can_publish = user_departments.can_publish or excluded.can_publish;
  update public.departments set lead_user_id = coalesce(lead_user_id, p_user) where id = p_dept and p_lead;
$$;

create function app.seed_workspace() returns void language plpgsql security definer set search_path = '' as $$
declare f uuid; tan uuid; van uuid; sne uuid; div uuid; kus uuid; script text; tpl text;
begin
  if exists (select 1 from public.app_settings where key = 'workspace_seeded') then return; end if;
  select id into f from public.users where role = 'admin' and is_active and not is_sample and removed_at is null order by created_at limit 1;
  if f is null then return; end if;
  update public.users set title = coalesce(title, 'Founder & CEO') where id = f;
  perform app.seed_dept(f, 'finance', true); perform app.seed_dept(f, 'academic', true);
  tan := app.seed_person('tanisha', 'Tanisha', 'manager', f, 'Communications & Operations Lead');
  perform app.seed_dept(tan, 'comms_ops', true); perform app.seed_dept(tan, 'calling', true);
  van := app.seed_person('vandana', 'Vandana', 'caller', tan, 'HR, Recruitment & Staff Onboarding');
  perform app.seed_dept(van, 'hr', true);
  sne := app.seed_person('sneha', 'Sneha', 'caller', f, 'Marketing, Product Strategy & Development');
  perform app.seed_dept(sne, 'marketing', true);
  div := app.seed_person('divyanka', 'Divyanka', 'caller', f, 'Social Media, Design, Video & Publishing');
  perform app.seed_dept(div, 'social', true);
  kus := app.seed_person('kushagra', 'Kushagra', 'caller', f, 'Operations & Student Success');
  perform app.seed_dept(kus, 'student_success', true);
  insert into public.reporting_lines (user_id, manager_id, line_type) values (sne, tan, 'solid'), (div, tan, 'solid') on conflict (user_id, manager_id) do nothing;
  -- Members who were already calling stay in Calling & Admissions.
  insert into public.user_departments (user_id, department_id) select u.id, 'calling' from public.users u
  where u.role = 'caller' and u.is_active and u.removed_at is null and not exists (select 1 from public.user_departments d where d.user_id = u.id) on conflict do nothing;
  insert into public.org_placeholders (label, description, manager_id, dotted_manager_id, department_id, status, sort) values
    ('Calling & Admissions team', 'Planned: enquiries, demo bookings, follow-ups', tan, null, 'calling', 'planned', 10),
    ('Tutor', 'Planned: class delivery. Coordinates schedules with Tanisha', f, tan, 'academic', 'planned', 20),
    ('Placement owner', 'To be confirmed: employer outreach, interview referrals, offer verification', f, null, 'placement', 'tbc', 30);

  insert into public.kpi_definitions (department_id, name, unit, source, daily_target, sort) values
    ('calling', 'Calls', '', 'calls', 40, 1), ('calling', 'Connected', '', 'connected', 15, 2), ('calling', 'Demos booked', '', 'demos', 3, 3), ('calling', 'Admissions', '', 'manual', null, 4),
    ('hr', 'Interviews scheduled', '', 'manual', null, 1), ('hr', 'Onboardings completed', '', 'manual', null, 2),
    ('marketing', 'Campaigns launched', '', 'manual', null, 1), ('marketing', 'Pages / features shipped', '', 'manual', null, 2),
    ('social', 'Posts published', '', 'manual', null, 1), ('social', 'Reels / videos published', '', 'manual', null, 2), ('social', 'Reach', '', 'manual', null, 3),
    ('student_success', 'Student issues resolved', '', 'manual', null, 1), ('student_success', 'Response time', 'hours', 'manual', null, 2),
    ('academic', 'Classes taken', '', 'manual', null, 1), ('academic', 'Attendance', '%', 'manual', null, 2), ('academic', 'Student rating', '/5', 'manual', null, 3),
    ('placement', 'Employer outreach', '', 'manual', null, 1), ('placement', 'Referrals', '', 'manual', null, 2), ('placement', 'Offers', '', 'manual', null, 3),
    ('comms_ops', 'Tasks done', '', 'tasks_done', null, 1);

  script := coalesce((select value #>> '{}' from public.app_settings where key = 'caller_script'), '');
  select string_agg('### ' || name || E'\n' || body, E'\n\n' order by sort) into tpl from public.templates;
  insert into public.brain_pages (title, body, section, page_type, tags, owner_id, status, pinned, start_here, created_by, updated_by) values
   ('Team structure and who reports to whom', E'**Abhigyan Rai** — Founder & CEO (Admin). Finance & Accounts, Academic Quality.\n\n**Tanisha** — Communications & Operations Lead (Manager). Reports to Abhigyan.\n- **Vandana** — Internal HR, recruitment, staff onboarding. Reports to Tanisha.\n- **Calling & Admissions team** (planned) — enquiries, demo bookings, follow-ups. Reports to Tanisha.\n\n**Sneha** — Marketing, product strategy, development. Reports to both Abhigyan and Tanisha.\n\n**Divyanka** — Social media, design, video, publishing. Reports to both Abhigyan and Tanisha.\n\n**Kushagra** — Operations & Student Success. Reports to Abhigyan.\n\n**Tutor** (planned) — reports to Abhigyan, coordinates schedules with Tanisha.\n\n**Placement** — owner to be confirmed (employer outreach, interview referrals, offer verification).\n\nThe live chart is in People → Org chart.', 'company', 'page', '{hierarchy,team,org chart}', f, 'draft', true, '{everyone}', f, f),
   ('Calling script: first call and demo booking', script || E'\n\nRULE: never quote placement rates, salary figures or trainer names unless Admin has approved that exact line.', 'calling', 'script', '{script,calling,demo,objections}', f, 'draft', true, '{calling}', f, f),
   ('WhatsApp templates for leads', 'Use these from the lead screen (WhatsApp button). {name}, {course}, {date}, {time} fill in automatically.' || E'\n\n' || coalesce(tpl, ''), 'calling', 'template', '{whatsapp,templates,calling}', f, 'draft', false, '{calling}', f, f),
   ('Demo week runbook (7–11 January 2027)', E'Free demo classes run **7–11 January 2027**. Batch 9 starts **14 January 2027**.\n\n## Before demo week\n- [ ] Demo timings and joining links confirmed by Admin\n- [ ] Every booked lead has the joining details on WhatsApp\n- [ ] Reminder task the evening before each demo\n\n## Each demo day\n- [ ] Reminder WhatsApp to that day''s booked leads\n- [ ] Attendance marked on each lead (Demo attended)\n- [ ] Follow-up call within 24 hours for everyone who attended\n\n## After demo week\n- [ ] Payment follow-ups before Batch 9 starts on 14 January\n\nAdmin: add timings, links and owners here before publishing.', 'student_success', 'sop', '{demo week,runbook,batch 9}', f, 'draft', true, '{calling,student_success}', f, f),
   ('Batch 9 facts', E'Only Admin-approved facts go on this page. Quote nothing else to students.\n\n- Batch 9 starts: **14 January 2027**\n- Free demo classes: **7–11 January 2027**\n- Onboarding fee: **₹15,000** to start\n\nNever quote placement rates, salary figures or trainer names unless Admin has approved that exact line.', 'company', 'faq', '{batch 9,fees,facts}', f, 'draft', true, '{everyone}', f, f),
   ('New team member onboarding checklist', E'Welcome to NaukriSala! Do these in your first week:\n\n- [ ] Log in to the CRM and set your own password\n- [ ] Ask Admin to add your WhatsApp number (for CRM alerts)\n- [ ] Read every page in Brain → Start here\n- [ ] Open your department in Departments and read its Brain section\n- [ ] Send your first daily update before the deadline\n- [ ] Book a short intro call with Abhigyan from Schedule', 'hr', 'sop', '{onboarding,checklist,new joiner}', f, 'draft', true, '{everyone}', f, f),
   ('How to write your daily update', E'Send it every working day (Monday to Saturday) before the deadline shown on the Daily update page.\n\n- **Done**: what you finished today, with links where possible\n- **Left**: what is still open\n- **Blocked**: what stops you, and who can unblock it\n- **Tomorrow**: your plan\n\nYour department numbers (calls, posts, students helped and so on) are on the same form. Numbers from the CRM fill in by themselves.\n\nYour manager(s) and Abhigyan see it at once. Missing updates turn your progress red.', 'company', 'sop', '{daily update,guide}', f, 'draft', false, '{everyone}', f, f),
   ('How to book a call with Abhigyan', E'Any team member can book a 30-minute call with Abhigyan.\n\n1. Open **Schedule** (or tap + → Book call)\n2. Pick a day and a free slot (busy times are hidden)\n3. Choose the topic and write the agenda: what you need decided or help with\n4. Confirm. You get the meeting link at once, plus WhatsApp and in-app reminders 1 hour and 10 minutes before\n\nUsual times: Monday to Saturday, 3:00–5:30 PM and 9:00–11:30 PM. Sunday off.\nYou can have up to 2 upcoming calls. Reschedule or cancel from Schedule. After the call, add the outcome on the call page.', 'company', 'sop', '{call,abhigyan,schedule,booking}', f, 'draft', false, '{everyone}', f, f);
  insert into public.brain_versions (page_id, version, title, body, tags, editor_id, editor_name, change_note)
  select id, 1, title, body, tags, f, app.uname(f), 'Seeded draft for Admin review' from public.brain_pages;

  update public.app_settings set value = jsonb_set(value, '{founder_id}', to_jsonb(f::text)) where key = 'founder_calls';
  insert into public.app_settings (key, value) values ('workspace_seeded', to_jsonb(now()));
end $$;
do $$ begin
  if exists (select 1 from public.users where role = 'admin' and is_active and not is_sample) then perform app.seed_workspace(); end if;
end $$;

---------------------------------------------------------------- grants
revoke execute on all functions in schema app from public;
grant execute on function app.is_active_user(), app.is_admin(), app.can_see_user(uuid), app.can_see_lead(uuid, uuid), app.my_role(), app.can_see_task(uuid),
  app.can_see_meeting(uuid), app.can_manage_meeting(uuid, text), app.task_visible(uuid, uuid, public.approval_status, boolean, text, uuid), app.in_dept(text), app.in_calling(),
  app.brain_readable(text, text, uuid, uuid), app.can_read_brain(uuid), app.can_publish_brain(text), app.tags_text(text[]), app.is_system() to authenticated;
do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('task_create','task_set_progress','task_set_meta','task_comment_add','team_board','announcement_post','announcement_remove',
             'person_card','admin_set_profile','admin_set_lines','admin_save_department','admin_save_placeholder','feedback_add','team_directory','team_progress','update_calendar',
             'progress_settings_save','department_kpis','kpi_save','goals_list','goal_save','goal_update','daily_update_submit','brain_save','brain_set_status','brain_decide','brain_restore',
             'brain_feedback_set','brain_search','brain_ask','brain_question_mark','brain_question_resolve','brain_from_meeting','founder_public','google_sealed_for_booking','founder_slots',
             'founder_call_book','founder_call_set_link','founder_call_decide','founder_call_reschedule','founder_call_cancel','founder_call_no_show','founder_call_outcome',
             'founder_settings_save','founder_block') loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('worker_ask_claim','worker_ask_result') loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
end $$;
