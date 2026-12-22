-- NaukriSala CRM Phases 2-3: leads, calls, unified timeline, tasks, WhatsApp templates, caller script.
-- Every change goes through a checked function that also writes the lead timeline. History rows are never edited.

create type public.lead_stage as enum ('new','assigned','attempting','connected','interested','demo_booked','demo_attended',
  'counselling_done','payment_pending','enrolled','not_interested','wrong_number','lost','on_hold');
create type public.call_outcome as enum ('connected','no_answer','busy','switched_off','wrong_number','call_later','interested',
  'demo_booked','not_interested','already_enrolled','converted');
create type public.task_status as enum ('todo','in_progress','blocked','submitted','completed','cancelled');

create table public.courses (name text primary key, sort int not null);
insert into public.courses values ('AML & KYC',1),('SAP FICO',2),('ServiceNow',3),('Data Science & AI',4),('STOM',5),('Power BI',6),
 ('Data Analyst',7),('Workday',8),('Full Stack Python',9),('Full Stack Java',10),('Software Testing',11),('IB Operations',12),
 ('Web Development',13),('.NET',14),('Database & BI',15),('Not sure yet',99);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  mobile text not null unique check (mobile ~ '^\+91[6-9][0-9]{9}$'),
  whatsapp text check (whatsapp ~ '^\+91[6-9][0-9]{9}$'),
  email text, city text, state text, graduation_year int check (graduation_year between 1970 and 2035),
  current_profile text, experience_years numeric(4,1) check (experience_years between 0 and 50), current_company text,
  course text references public.courses on update cascade, source text not null default 'Manual'
    check (source in ('Website Popup','Counselling Form','Contact Form','Chat','Call-back','Meta Ad','Google Ad','WhatsApp','Referral','Walk-in','CSV Import','Manual')),
  source_url text, preferred_channel text not null default 'Call' check (preferred_channel in ('Call','WhatsApp','Email')),
  consent boolean not null default true, priority text not null default 'warm' check (priority in ('hot','warm','cold')),
  owner_id uuid references public.users, stage public.lead_stage not null default 'new', lost_reason text,
  next_follow_up_at timestamptz, last_contacted_at timestamptz, attempts int not null default 0,
  demo_at timestamptz, fee_amount int, payment_status text check (payment_status in ('pending','partial','paid')),
  notes text, is_sample boolean not null default false,
  created_by uuid references public.users, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index leads_owner_idx on public.leads (owner_id, stage);
create index leads_follow_idx on public.leads (next_follow_up_at) where next_follow_up_at is not null;
create index leads_stage_idx on public.leads (stage);
create index leads_created_idx on public.leads (created_at desc);

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads on delete cascade, caller_id uuid not null references public.users,
  outcome public.call_outcome not null, duration_s int not null default 0 check (duration_s between 0 and 36000),
  note text, next_follow_up_at timestamptz, task_id uuid, recording_url text, created_at timestamptz not null default now()
);
create index calls_lead_idx on public.calls (lead_id, created_at desc);
create index calls_caller_idx on public.calls (caller_id, created_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 200), description text,
  type text not null default 'Other' check (type in ('Call Follow-up','Demo Booking','Demo Reminder','Payment Follow-up','Document Collection','Lead Research','Content','Operations','Other')),
  lead_id uuid references public.leads on delete cascade, call_id uuid references public.calls,
  parent_id uuid references public.tasks on delete cascade,
  assignee_id uuid not null references public.users, assigner_id uuid references public.users,
  priority text not null default 'normal' check (priority in ('urgent','high','normal','low')),
  due_at timestamptz, status public.task_status not null default 'todo', proof_required boolean not null default false,
  proof text, block_reason text, review_comment text, is_auto boolean not null default false, is_sample boolean not null default false,
  completed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index tasks_assignee_idx on public.tasks (assignee_id, status, due_at);
create index tasks_lead_idx on public.tasks (lead_id);
alter table public.calls add constraint calls_task_fk foreign key (task_id) references public.tasks on delete set null;

create table public.activities (
  id bigint generated always as identity primary key,
  lead_id uuid references public.leads on delete cascade, task_id uuid references public.tasks on delete cascade,
  actor_id uuid, actor_name text not null default 'System',
  kind text not null check (kind in ('created','assigned','stage','call','note','task','whatsapp','edit','demo','payment','import')),
  summary text not null, meta jsonb not null default '{}', created_at timestamptz not null default now()
);
create index activities_lead_idx on public.activities (lead_id, id desc);
create index activities_task_idx on public.activities (task_id, id desc);

create table public.templates (key text primary key, name text not null, body text not null, sort int not null);
insert into public.templates values
 ('first_contact','First contact','Hello {name}, this is {caller} from NaukriSala. You enquired about our {course} programme. Free demo classes run 7–11 January and Batch 9 starts 14 January. Reply DEMO and I will book your free seat.',1),
 ('no_answer','No answer','Hello {name}, {caller} from NaukriSala tried calling you about the {course} programme. When is a good time to talk for two minutes?',2),
 ('demo_booked','Demo booked','Done, {name}. Your free demo is booked for {date} at {time}. Joining details will come here on WhatsApp. Please join 5 minutes early.',3),
 ('demo_reminder','Demo reminder','Reminder, {name}: your NaukriSala free demo is {date} at {time}. Keep a notebook ready. Reply if you need to reschedule.',4),
 ('after_demo','After demo','Hello {name}, hope the demo was useful. Batch 9 starts 14 January and seats are limited. Shall I block your seat? Onboarding is ₹15,000, remaining fee after placement.',5),
 ('payment','Payment follow-up','Hello {name}, your seat for Batch 9 is on hold till {date}. Complete the ₹15,000 onboarding to confirm it: {payment_link}. Reply here if you face any issue.',6),
 ('call_later','Call later agreed','As discussed, {name}, I will call you on {date} at {time}. Save this number so you recognise the call.',7);

insert into public.app_settings (key, value) values
 ('auto_assign', 'true'),
 ('retry_rules', '{"max_attempts_per_day":3,"no_answer_limit":8,"sla_minutes":30}'),
 ('caller_script', to_jsonb($s$OPENING
Hello, am I speaking with {name}? This is {caller} from NaukriSala. You filled our form for the {course} programme, so I am calling to help you with the details. Is this a good time for two minutes?

QUALIFY (pick 3)
• What are you doing currently: studying, working, or looking for a job?
• Which city are you based in?
• Have you worked in banking or finance before, or is this a fresh start?
• When do you want to start working by?

PITCH (AML & KYC)
Our AML & KYC programme is live classes, one hour daily. The full programme is 45 days: 30 days of teaching and 15 days of interview preparation. We also build your LinkedIn and Naukri profiles and arrange interviews through our HR network. Before you decide anything, attend the free demo classes from 7 to 11 January. Batch 9 starts 14 January.

FEE (only if asked)
Onboarding is ₹15,000 to start. The remaining fee is paid after placement, in salary-linked instalments. The demo classes are free, so first attend and then decide.

OBJECTIONS
"Send details on WhatsApp" → Sure, I will send it now. Also, shall I book your free demo seat for {date}? Seats are limited per session.
"Fees are high" → You pay only ₹15,000 to start; the rest is after placement, from salary. And the demo is free, so you can judge the teaching first.
"I will think and call back" → Of course. Demo seats for 7 to 11 January fill first, so I will block one for you and confirm on WhatsApp.
"Already enrolled elsewhere / got a job" → Congratulate, mark the outcome, close politely. Do not argue.
"Not interested" → No problem. Can I ask what you are planning instead, so I do not disturb you again?

CLOSE
I am booking your free demo for {date, time}. You will get the joining details on WhatsApp. Please save this number. Anything else you want to ask me?

RULE: never quote placement rates, salary figures or trainer names unless Admin has approved that exact line.$s$::text));

---------------------------------------------------------------- who sees which lead
create function app.my_role() returns public.user_role language sql stable security definer set search_path = '' as
$$ select role from public.users where id = auth.uid() and is_active $$;

create function app.can_see_lead(p_owner uuid, p_lead uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (
    app.is_admin()
    or (p_owner is null and app.my_role() = 'manager')
    or (p_owner is not null and app.can_see_user(p_owner))
    or exists (select 1 from public.calls c where c.lead_id = p_lead and c.caller_id = auth.uid()))
$$;
-- Can I assign work to this person? Self or anyone below me. Callers only to themselves.
create function app.can_assign_to(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users where id = p_user and is_active)
    and (p_user = auth.uid() or (app.my_role() in ('admin','manager') and app.can_see_user(p_user)))
$$;
create function app.lead_check(p_id uuid) returns public.leads language plpgsql stable security definer set search_path = '' as $$
declare l public.leads;
begin
  select * into l from public.leads where id = p_id;
  if l.id is null or not app.can_see_lead(l.owner_id, l.id) then raise exception 'Lead not found.' using errcode = 'P0001'; end if;
  return l;
end $$;
create function app.log(p_lead uuid, p_kind text, p_summary text, p_meta jsonb default '{}', p_task uuid default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.activities (lead_id, task_id, actor_id, actor_name, kind, summary, meta)
  values (p_lead, p_task, auth.uid(), app.actor_name(), p_kind, p_summary, coalesce(p_meta, '{}'))
$$;
create function app.stage_label(s public.lead_stage) returns text language sql immutable set search_path = '' as $$
  select case s when 'new' then 'New' when 'assigned' then 'Assigned' when 'attempting' then 'Attempting Contact' when 'connected' then 'Connected'
   when 'interested' then 'Interested' when 'demo_booked' then 'Demo Booked' when 'demo_attended' then 'Demo Attended'
   when 'counselling_done' then 'Counselling Done' when 'payment_pending' then 'Payment Pending' when 'enrolled' then 'Enrolled'
   when 'not_interested' then 'Not Interested' when 'wrong_number' then 'Wrong Number' when 'lost' then 'Lost' else 'On Hold' end
$$;
create function app.mobile(p text) returns text language sql immutable set search_path = '' as $$
  select case when d ~ '^[6-9][0-9]{9}$' then '+91' || d end
  from (select regexp_replace(regexp_replace(coalesce(p, ''), '[\s()+-]', '', 'g'), '^(91|0)(?=[6-9][0-9]{9}$)', '') as d) x
$$;
-- Round-robin: the active caller with the fewest leads given today (then fewest open leads).
create function app.next_caller() returns uuid language sql stable security definer set search_path = '' as $$
  select u.id from public.users u
  where u.role = 'caller' and u.is_active and not u.is_sample
  order by (select count(*) from public.activities a where a.kind = 'assigned' and a.meta->>'to' = u.id::text and a.created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
           (select count(*) from public.leads l where l.owner_id = u.id and l.stage not in ('enrolled','lost','not_interested','wrong_number')), u.created_at
  limit 1
$$;

---------------------------------------------------------------- row-level security
alter table public.courses enable row level security;
alter table public.leads enable row level security;
alter table public.calls enable row level security;
alter table public.tasks enable row level security;
alter table public.activities enable row level security;
alter table public.templates enable row level security;
revoke all on public.courses, public.leads, public.calls, public.tasks, public.activities, public.templates from anon, authenticated;
grant select on public.courses, public.leads, public.calls, public.tasks, public.activities, public.templates to authenticated;
create policy "team reads courses" on public.courses for select to authenticated using (app.is_active_user());
create policy "team reads templates" on public.templates for select to authenticated using (app.is_active_user());
create policy "see leads in my chain" on public.leads for select to authenticated using (app.can_see_lead(owner_id, id));
create policy "see calls on my leads" on public.calls for select to authenticated
  using (caller_id = auth.uid() and app.is_active_user() or exists (select 1 from public.leads l where l.id = lead_id and app.can_see_lead(l.owner_id, l.id)));
create policy "see my chain's tasks" on public.tasks for select to authenticated
  using (app.is_active_user() and (app.can_see_user(assignee_id) or assigner_id = auth.uid()));
create policy "see timeline" on public.activities for select to authenticated using (app.is_active_user() and (
  (lead_id is not null and exists (select 1 from public.leads l where l.id = lead_id and app.can_see_lead(l.owner_id, l.id)))
  or (task_id is not null and exists (select 1 from public.tasks t where t.id = task_id and (app.can_see_user(t.assignee_id) or t.assigner_id = auth.uid())))));
create trigger history_locked before update or delete on public.activities for each row execute function app.no_change();
create function app.calls_locked() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and exists (select 1 from public.leads where id = old.lead_id) then raise exception 'Call records cannot be deleted.' using errcode = 'P0001'; end if;
  if tg_op = 'UPDATE' and (new.lead_id, new.caller_id, new.outcome, new.duration_s, new.note, new.created_at) is distinct from (old.lead_id, old.caller_id, old.outcome, old.duration_s, old.note, old.created_at) then
    raise exception 'Call records cannot be changed.' using errcode = 'P0001'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger calls_locked before update or delete on public.calls for each row execute function app.calls_locked();

---------------------------------------------------------------- leads
create function public.lead_find_mobile(p_mobile text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m text := app.mobile(p_mobile); l public.leads;
begin
  if not app.is_active_user() then return null; end if;
  if m is null then return jsonb_build_object('valid', false); end if;
  select * into l from public.leads where mobile = m;
  if l.id is null then return jsonb_build_object('valid', true, 'exists', false); end if;
  if app.can_see_lead(l.owner_id, l.id) then return jsonb_build_object('valid', true, 'exists', true, 'id', l.id, 'name', l.full_name); end if;
  return jsonb_build_object('valid', true, 'exists', true, 'owner', (select full_name from public.users where id = l.owner_id));
end $$;

create function public.lead_create(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me public.user_role := app.my_role(); m text := app.mobile(p->>'mobile'); owner uuid; new_id uuid; dup jsonb; auto boolean;
begin
  if me is null then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if m is null then raise exception 'Enter a 10-digit Indian mobile number.' using errcode = 'P0001', hint = 'mobile'; end if;
  dup := public.lead_find_mobile(m);
  if (dup->>'exists')::boolean then raise exception 'This mobile number is already a lead%.', coalesce(': ' || (dup->>'name'), '') using errcode = 'P0001', hint = 'mobile', detail = coalesce(dup->>'id', ''); end if;
  owner := nullif(p->>'owner_id', '')::uuid;
  if me = 'caller' then owner := auth.uid();
  elsif owner is not null and not app.can_assign_to(owner) then raise exception 'You can only assign to yourself or your team.' using errcode = 'P0001', hint = 'owner_id';
  elsif owner is null then
    select (value)::text::boolean into auto from public.app_settings where key = 'auto_assign';
    if coalesce(auto, false) then owner := app.next_caller(); end if;
  end if;
  insert into public.leads (full_name, mobile, whatsapp, email, city, state, graduation_year, current_profile, experience_years, current_company,
    course, source, source_url, preferred_channel, priority, owner_id, stage, next_follow_up_at, notes, is_sample, created_by)
  values (btrim(p->>'full_name'), m, coalesce(app.mobile(p->>'whatsapp'), m), nullif(lower(btrim(p->>'email')), ''), nullif(btrim(p->>'city'), ''),
    nullif(btrim(p->>'state'), ''), nullif(p->>'graduation_year', '')::int, nullif(btrim(p->>'current_profile'), ''),
    nullif(p->>'experience_years', '')::numeric, nullif(btrim(p->>'current_company'), ''), nullif(p->>'course', ''),
    coalesce(nullif(p->>'source', ''), 'Manual'), nullif(p->>'source_url', ''), coalesce(nullif(p->>'preferred_channel', ''), 'Call'),
    coalesce(nullif(p->>'priority', ''), 'warm'), owner, case when owner is null then 'new' else 'assigned' end::public.lead_stage,
    nullif(p->>'next_follow_up_at', '')::timestamptz, nullif(btrim(p->>'notes'), ''), coalesce((p->>'is_sample')::boolean, false), auth.uid())
  returning id into new_id;
  perform app.log(new_id, 'created', 'Lead added from ' || coalesce(nullif(p->>'source', ''), 'Manual'));
  if owner is not null then
    perform app.log(new_id, 'assigned', 'Assigned to ' || (select full_name from public.users where id = owner), jsonb_build_object('to', owner));
  end if;
  if nullif(btrim(p->>'notes'), '') is not null then perform app.log(new_id, 'note', btrim(p->>'notes')); end if;
  return new_id;
end $$;

create function public.lead_update(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leads := app.lead_check(p_id); m text := coalesce(app.mobile(p->>'mobile'), l.mobile); changed text[] := '{}';
begin
  if p ? 'mobile' and app.mobile(p->>'mobile') is null then raise exception 'Enter a 10-digit Indian mobile number.' using errcode = 'P0001', hint = 'mobile'; end if;
  if m <> l.mobile and exists (select 1 from public.leads where mobile = m) then raise exception 'This mobile number is already a lead.' using errcode = 'P0001', hint = 'mobile'; end if;
  update public.leads set full_name = coalesce(nullif(btrim(p->>'full_name'), ''), full_name), mobile = m,
    whatsapp = coalesce(app.mobile(p->>'whatsapp'), m), email = nullif(lower(btrim(p->>'email')), ''), city = nullif(btrim(p->>'city'), ''),
    state = nullif(btrim(p->>'state'), ''), graduation_year = nullif(p->>'graduation_year', '')::int, current_profile = nullif(btrim(p->>'current_profile'), ''),
    experience_years = nullif(p->>'experience_years', '')::numeric, current_company = nullif(btrim(p->>'current_company'), ''),
    course = nullif(p->>'course', ''), source = coalesce(nullif(p->>'source', ''), source), preferred_channel = coalesce(nullif(p->>'preferred_channel', ''), preferred_channel),
    priority = coalesce(nullif(p->>'priority', ''), priority), updated_at = now()
  where id = p_id;
  perform app.log(p_id, 'edit', 'Lead details updated');
end $$;

create function public.lead_set_stage(p_id uuid, p_stage public.lead_stage, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leads := app.lead_check(p_id);
begin
  if p_stage = l.stage then return; end if;
  if p_stage in ('lost','not_interested') and nullif(btrim(p_reason), '') is null then raise exception 'Choose a reason.' using errcode = 'P0001', hint = 'reason'; end if;
  update public.leads set stage = p_stage, lost_reason = case when p_stage in ('lost','not_interested') then btrim(p_reason) else lost_reason end,
    next_follow_up_at = case when p_stage in ('enrolled','lost','not_interested','wrong_number') then null else next_follow_up_at end, updated_at = now()
  where id = p_id;
  perform app.log(p_id, 'stage', app.stage_label(l.stage) || ' → ' || app.stage_label(p_stage) || coalesce(' (' || nullif(btrim(p_reason), '') || ')', ''),
    jsonb_build_object('from', l.stage, 'to', p_stage));
end $$;

create function public.lead_assign(p_ids uuid[], p_owner uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare l public.leads; n int := 0; who text;
begin
  if app.my_role() not in ('admin','manager') then raise exception 'Only an Admin or Manager can assign leads.' using errcode = '42501'; end if;
  if p_owner is not null and not app.can_assign_to(p_owner) then raise exception 'You can only assign to your own team.' using errcode = 'P0001'; end if;
  select full_name into who from public.users where id = p_owner;
  for l in select * from public.leads where id = any(p_ids) loop
    if not app.can_see_lead(l.owner_id, l.id) or l.owner_id is not distinct from p_owner then continue; end if;
    update public.leads set owner_id = p_owner, stage = case when stage = 'new' and p_owner is not null then 'assigned' else stage end, updated_at = now() where id = l.id;
    perform app.log(l.id, 'assigned', case when p_owner is null then 'Moved to Unassigned' else 'Assigned to ' || who end
      || coalesce(' (was ' || (select full_name from public.users where id = l.owner_id) || ')', ''), jsonb_build_object('to', p_owner, 'from', l.owner_id));
    n := n + 1;
  end loop;
  return n;
end $$;

create function public.lead_bulk_stage(p_ids uuid[], p_stage public.lead_stage) returns int
language plpgsql security definer set search_path = '' as $$
declare i uuid; n int := 0;
begin
  if p_stage in ('lost','not_interested') then raise exception 'Set Lost or Not Interested one lead at a time, with a reason.' using errcode = 'P0001'; end if;
  foreach i in array p_ids loop perform public.lead_set_stage(i, p_stage); n := n + 1; end loop;
  return n;
end $$;

create function public.lead_note(p_id uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lead_check(p_id);
  if nullif(btrim(p_text), '') is null then raise exception 'Write a note first.' using errcode = 'P0001', hint = 'note'; end if;
  perform app.log(p_id, 'note', btrim(p_text));
  update public.leads set updated_at = now() where id = p_id;
end $$;

create function public.lead_whatsapp(p_id uuid, p_template text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.lead_check(p_id);
  perform app.log(p_id, 'whatsapp', 'WhatsApp sent: ' || coalesce((select name from public.templates where key = p_template), 'Custom message'), jsonb_build_object('template', p_template));
end $$;

-- CSV import: rows already parsed. Duplicates (in file or in CRM) and bad rows are reported, never created.
create function public.lead_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; i int := 0; made int := 0; dups jsonb := '[]'; bad jsonb := '[]'; seen text[] := '{}'; m text; owner uuid; id uuid; st public.lead_stage;
begin
  if app.my_role() not in ('admin','manager') then raise exception 'Only an Admin or Manager can import leads.' using errcode = '42501'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1; m := app.mobile(r->>'mobile');
    if m is null then bad := bad || jsonb_build_object('row', i, 'name', r->>'full_name', 'why', 'Mobile is not a 10-digit Indian number'); continue; end if;
    if nullif(btrim(r->>'full_name'), '') is null then bad := bad || jsonb_build_object('row', i, 'name', '', 'why', 'Name is missing'); continue; end if;
    if m = any(seen) or exists (select 1 from public.leads where mobile = m) then dups := dups || jsonb_build_object('row', i, 'name', r->>'full_name', 'mobile', m); continue; end if;
    if nullif(r->>'course', '') is not null and not exists (select 1 from public.courses where name = r->>'course') then r := r - 'course'; end if;
    seen := seen || m;
    select u.id into owner from public.users u where lower(u.email) = lower(case when btrim(r->>'owner_email') like '%@%' then btrim(r->>'owner_email') else btrim(r->>'owner_email') || '@login.naukrisala-crm.in' end) and u.is_active and app.can_assign_to(u.id);
    begin
      st := coalesce(nullif(case lower(btrim(r->>'stage')) when 'calling' then 'attempting' when 'negotiation' then 'payment_pending' when 'converted' then 'enrolled'
        else replace(lower(btrim(r->>'stage')), ' ', '_') end, '')::public.lead_stage, case when owner is null then 'new' else 'assigned' end::public.lead_stage);
    exception when others then st := case when owner is null then 'new' else 'assigned' end::public.lead_stage;
    end;
    insert into public.leads (full_name, mobile, whatsapp, email, city, state, graduation_year, current_profile, experience_years, current_company,
      course, source, priority, owner_id, stage, next_follow_up_at, notes, created_by)
    values (btrim(r->>'full_name'), m, coalesce(app.mobile(r->>'whatsapp'), m), nullif(lower(btrim(r->>'email')), ''), nullif(btrim(r->>'city'), ''), nullif(btrim(r->>'state'), ''),
      case when r->>'graduation_year' ~ '^\d{4}$' then (r->>'graduation_year')::int end, nullif(btrim(r->>'current_profile'), ''),
      case when r->>'experience_years' ~ '^\d+(\.\d+)?$' then (r->>'experience_years')::numeric end, nullif(btrim(r->>'current_company'), ''),
      nullif(r->>'course', ''), case when r->>'source' in ('Website Popup','Counselling Form','Contact Form','Chat','Call-back','Meta Ad','Google Ad','WhatsApp','Referral','Walk-in','Manual') then r->>'source' else 'CSV Import' end,
      case when lower(r->>'priority') in ('hot','warm','cold') then lower(r->>'priority') else 'warm' end, owner, st,
      case when r->>'next_follow_up' ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$' then ((r->>'next_follow_up') || ' Asia/Kolkata')::timestamptz end,
      nullif(btrim(r->>'notes'), ''), auth.uid()) returning leads.id into id;
    perform app.log(id, 'import', 'Imported from CSV' || coalesce(', assigned to ' || (select full_name from public.users where users.id = owner), ''),
      jsonb_build_object('to', owner));
    made := made + 1;
  end loop;
  return jsonb_build_object('created', made, 'duplicates', dups, 'invalid', bad);
end $$;

---------------------------------------------------------------- calls
create function public.call_log(p_lead uuid, p_outcome public.call_outcome, p_duration int, p_note text, p_next timestamptz,
  p_stage public.lead_stage default null, p_reason text default null, p_demo_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leads := app.lead_check(p_lead); cid uuid; tid uuid; label text; stg public.lead_stage; noans int; rules jsonb;
begin
  if p_outcome = 'connected' and nullif(btrim(p_note), '') is null then raise exception 'Add a short note about the call.' using errcode = 'P0001', hint = 'note'; end if;
  if p_outcome in ('call_later','no_answer','busy') and p_next is null then raise exception 'Pick when to call back.' using errcode = 'P0001', hint = 'next'; end if;
  if p_outcome = 'demo_booked' and p_demo_at is null then raise exception 'Pick the demo date and time.' using errcode = 'P0001', hint = 'demo'; end if;
  if p_outcome = 'not_interested' and nullif(btrim(p_reason), '') is null then raise exception 'Choose a reason.' using errcode = 'P0001', hint = 'reason'; end if;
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

-- The caller's worklist, already in order: overdue follow-ups, today's by time, new leads, retries.
create function public.call_queue(p_filter text default 'all') returns setof public.leads
language sql stable security definer set search_path = '' as $$
  with mine as (
    select l.* from public.leads l
    where app.is_active_user() and l.stage not in ('enrolled','lost','not_interested','wrong_number','on_hold')
      and (l.owner_id = auth.uid() or (app.my_role() in ('admin','manager') and l.owner_id is null)))
  select * from mine
  where case p_filter when 'follow' then next_follow_up_at is not null and next_follow_up_at < (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata'
                      when 'new' then stage in ('new','assigned') and attempts = 0
                      when 'retry' then attempts > 0 and next_follow_up_at is null
                      else next_follow_up_at is null or next_follow_up_at < (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata' end
  order by case when next_follow_up_at < now() then 0 when next_follow_up_at is not null then 1 when attempts = 0 then 2 else 3 end,
           next_follow_up_at nulls last, case priority when 'hot' then 0 when 'warm' then 1 else 2 end, created_at
  limit 200
$$;

---------------------------------------------------------------- tasks (basic; review flow in Phase 4)
create function public.task_create(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare who uuid := coalesce(nullif(p->>'assignee_id', '')::uuid, auth.uid()); tid uuid; lid uuid := nullif(p->>'lead_id', '')::uuid;
begin
  if not app.is_active_user() then raise exception 'Your login is switched off.' using errcode = '42501'; end if;
  if not app.can_assign_to(who) then raise exception 'You can only give tasks to yourself or your team.' using errcode = 'P0001', hint = 'assignee_id'; end if;
  if lid is not null then perform app.lead_check(lid); end if;
  insert into public.tasks (title, description, type, lead_id, assignee_id, assigner_id, priority, due_at, proof_required, parent_id)
  values (btrim(p->>'title'), nullif(btrim(p->>'description'), ''), coalesce(nullif(p->>'type', ''), 'Other'), lid, who, auth.uid(),
    coalesce(nullif(p->>'priority', ''), 'normal'), nullif(p->>'due_at', '')::timestamptz, coalesce((p->>'proof_required')::boolean, false), nullif(p->>'parent_id', '')::uuid)
  returning id into tid;
  perform app.log(lid, 'task', 'Task added: ' || btrim(p->>'title') || ' → ' || (select full_name from public.users where id = who), jsonb_build_object('task_id', tid), tid);
  return tid;
end $$;

create function public.task_set_status(p_id uuid, p_status public.task_status, p_text text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; mine boolean; boss boolean;
begin
  select * into t from public.tasks where id = p_id;
  if t.id is null or not (app.can_see_user(t.assignee_id) or t.assigner_id = auth.uid()) then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  mine := t.assignee_id = auth.uid(); boss := t.assigner_id = auth.uid() or (app.can_see_user(t.assignee_id) and t.assignee_id <> auth.uid());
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
    || t.title || coalesce(' (' || nullif(btrim(p_text), '') || ')', ''), jsonb_build_object('task_id', p_id, 'status', p_status), p_id);
end $$;

create function public.task_snooze(p_id uuid, p_until timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tasks set due_at = p_until, updated_at = now() where id = p_id and assignee_id = auth.uid() and status in ('todo','in_progress');
  if not found then raise exception 'Task not found.' using errcode = 'P0001'; end if;
end $$;

---------------------------------------------------------------- settings editable by Admin
create function public.template_save(p_key text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.templates set body = btrim(p_body) where key = p_key;
end $$;

---------------------------------------------------------------- sample leads (clearly marked, removable)
create function public.admin_sample_leads(p_add boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; names text[] := array['Riya Sharma','Aman Verma','Sneha Patel','Rahul Gupta','Pooja Singh','Karan Mehta','Neha Joshi','Vikas Yadav','Anjali Rao','Rohit Kumar','Priya Nair','Arjun Das','Kavya Iyer','Sahil Khan','Meera Pillai'];
  stages text[] := array['new','new','assigned','attempting','connected','interested','demo_booked','demo_attended','counselling_done','payment_pending','enrolled','attempting','interested','on_hold','not_interested'];
  srcs text[] := array['Website Popup','Counselling Form','Contact Form','Meta Ad','Google Ad','WhatsApp','Referral']; i int; owner uuid; lid uuid;
begin
  perform app.require_admin();
  if not p_add then delete from public.leads where is_sample; get diagnostics n = row_count; return n; end if;
  for i in 1..15 loop
    owner := case when i <= 2 then null else app.next_caller() end;
    insert into public.leads (full_name, mobile, course, source, priority, owner_id, stage, next_follow_up_at, city, is_sample, created_by, created_at, lost_reason)
    values ('[Sample] ' || names[i], '+9190000' || lpad((10000 + i)::text, 5, '0'), case when i % 4 = 0 then 'SAP FICO' else 'AML & KYC' end, srcs[1 + i % 7],
      case when i % 3 = 0 then 'hot' when i % 3 = 1 then 'warm' else 'cold' end, owner, stages[i]::public.lead_stage,
      case when i in (4,6,12) then now() - interval '1 hour' * i when i in (5,13) then now() + interval '3 hours' end,
      (array['Delhi','Mumbai','Pune','Bengaluru','Lucknow'])[1 + i % 5], true, auth.uid(), now() - interval '1 hour' * (i * 5),
      case when i = 15 then 'Joined another course' end)
    on conflict (mobile) do nothing returning id into lid;
    if lid is not null then perform app.log(lid, 'created', 'Sample lead added'); n := n + 1; end if;
  end loop;
  return n;
end $$;

revoke execute on all functions in schema app from public;
grant execute on function app.is_active_user(), app.is_admin(), app.can_see_user(uuid), app.can_see_lead(uuid, uuid), app.my_role() to authenticated;
revoke execute on function public.lead_find_mobile, public.lead_create, public.lead_update, public.lead_set_stage, public.lead_assign, public.lead_bulk_stage,
  public.lead_note, public.lead_whatsapp, public.lead_import, public.call_log, public.call_queue, public.task_create, public.task_set_status, public.task_snooze,
  public.template_save, public.admin_sample_leads from public, anon;
grant execute on function public.lead_find_mobile, public.lead_create, public.lead_update, public.lead_set_stage, public.lead_assign, public.lead_bulk_stage,
  public.lead_note, public.lead_whatsapp, public.lead_import, public.call_log, public.call_queue, public.task_create, public.task_set_status, public.task_snooze,
  public.template_save, public.admin_sample_leads to authenticated;
