-- 0017: WhatsApp chat intake. Chats are read and sorted; a lead is made only for a clear admissions enquiry. Nothing here can send a message.
-- Replaces the unused inbox of 0015 (it had no data and could send through the API).

do $$ begin if exists (select 1 from public.wa_chats) then raise exception 'wa_chats has data: move it first'; end if; end $$;
do $$ begin perform cron.unschedule('naukrisala-wa-chat'); exception when others then null; end $$;
drop trigger if exists wa_chat_follow on public.leads; drop trigger if exists wa_chat_purge on public.trash_items;
drop function public.wa_threads(), public.wa_inbox_state(), public.wa_done(text), public.wa_reply(text, text), public.wa_chat_claim(int), public.wa_chat_report(bigint, boolean, text, text), public.wa_chat_status(text, text, text), public.wa_incoming(jsonb), app.wa_chat_follow(), app.wa_chat_purge();
drop table public.wa_chats; drop function app.can_see_chat(text);

create table public.wa_conversations (
  id uuid primary key default gen_random_uuid(),
  contact text not null unique, phone text, display_name text,                 -- contact: phone, or the id the provider gives when there is no phone
  category text not null default 'unclear' check (category in ('admissions','student','jobs','partner','unclear')),
  course text references public.courses on update cascade on delete set null, topics text[] not null default '{}', summary text, evidence jsonb not null default '[]', confidence numeric(3,2) not null default 0,
  needs_review boolean not null default false, review_reason text, is_spam boolean not null default false, classified_by text not null default 'rules' check (classified_by in ('rules','staff')),
  category_locked boolean not null default false, course_locked boolean not null default false, lead_locked boolean not null default false,
  lead_id uuid, dept text, source text not null check (source in ('connected','pasted')), done boolean not null default false,
  last_message_at timestamptz, last_in_at timestamptz, classified_upto bigint not null default 0,
  created_by uuid references public.users on delete set null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
comment on column public.wa_conversations.lead_id is 'No foreign key on purpose: a lead that is restored from Trash gets its chat back.';
create index wa_conv_lead_idx on public.wa_conversations (lead_id); create index wa_conv_time_idx on public.wa_conversations (last_message_at desc);
create table public.wa_messages (
  id bigint generated always as identity primary key, conv_id uuid not null references public.wa_conversations on delete cascade,
  direction text not null check (direction in ('in','out')), kind text not null default 'text', body text not null, provider_id text unique, sender_name text,
  observed boolean not null default false,                                     -- out + observed: the provider reported a message sent from the Business App
  sent_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create index wa_messages_conv_idx on public.wa_messages (conv_id, sent_at, id);
alter table public.wa_conversations enable row level security; alter table public.wa_messages enable row level security;
revoke all on public.wa_conversations, public.wa_messages from anon, authenticated;
grant select on public.wa_conversations, public.wa_messages to authenticated;

create function app.wa_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (app.my_role() in ('admin','manager') or app.in_calling()) $$;
-- Admin: all. Others: chats of leads they can open. Without a lead: Managers, the department it was sent to, and the person who pasted it.
create function app.wa_can_see(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and exists (select 1 from public.wa_conversations c left join public.leads l on l.id = c.lead_id where c.id = p_id and (
    app.is_admin()
    or (l.id is not null and app.can_see_lead(l.owner_id, l.id))
    or (l.id is null and (app.my_role() = 'manager' or c.created_by = auth.uid()))
    or (c.dept in ('student_success','placement','hr') and not c.needs_review and exists (select 1 from public.user_departments d where d.user_id = auth.uid() and d.department_id = c.dept))))
$$;
create policy "see chats I may work on" on public.wa_conversations for select to authenticated using (app.wa_can_see(id));
create policy "see messages of those chats" on public.wa_messages for select to authenticated using (app.wa_can_see(conv_id));

create function app.wa_dept(p_category text) returns text language sql immutable set search_path = '' as $$
  select case p_category when 'admissions' then 'calling' when 'student' then 'student_success' when 'jobs' then 'placement' when 'partner' then 'hr' end $$;
-- Notifications name the contact, never the message. One unread notice per chat and person.
create function app.wa_notify(c public.wa_conversations, p_title text) returns void language plpgsql security definer set search_path = '' as $$
declare a record; own uuid := (select owner_id from public.leads where id = c.lead_id); lnk text := '/whatsapp?chat=' || c.id;
begin
  for a in select u.id from public.users u where u.is_active and u.removed_at is null and u.id is distinct from auth.uid() and (case
      when c.needs_review then u.role in ('admin','manager')
      when own is not null then u.id = own
      when c.category = 'admissions' then u.role in ('admin','manager')
      else exists (select 1 from public.user_departments d where d.user_id = u.id and d.department_id = c.dept)
        or (u.role in ('admin','manager') and not exists (select 1 from public.user_departments d join public.users x on x.id = d.user_id where d.department_id = c.dept and x.is_active and x.removed_at is null)) end) loop
    if not exists (select 1 from public.notifications where user_id = a.id and link = lnk and read_at is null) then
      insert into public.notifications (user_id, kind, title, link) values (a.id, 'lead', p_title || ': ' || coalesce(c.display_name, c.phone, 'WhatsApp contact'), lnk); end if;
  end loop;
end $$;

-- Applies a result. What staff decided (locked) is never changed by the rules.
create function app.wa_apply(p_id uuid, r jsonb, p_upto bigint) returns void language plpgsql security definer set search_path = '' as $$
declare c public.wa_conversations; old public.wa_conversations; ids uuid[]; l public.leads; cat text := r->>'category'; crs text; auto boolean; own uuid; m text;
begin
  select * into c from public.wa_conversations where id = p_id for update;
  if c.id is null or p_upto <= c.classified_upto then return; end if;
  old := c; c.classified_upto := p_upto;
  if cat not in ('admissions','student','jobs','partner','unclear') then cat := 'unclear'; end if;
  crs := (select name from public.courses where name = r->>'course');
  if not c.category_locked then
    if cat = 'unclear' and c.category <> 'unclear' and not coalesce((r->>'needs_review')::boolean, false) then null;      -- "ok, thanks" does not undo what is known
    elsif c.category <> 'unclear' and cat <> 'unclear' and cat <> c.category and not c.needs_review then
      c.needs_review := true; c.review_reason := 'The topic changed. Check the category'; c.evidence := coalesce(r->'evidence', '[]'); c.summary := left(r->>'summary', 300);
    else
      if not (cat = 'unclear' and c.category <> 'unclear') then c.category := cat; end if;
      c.confidence := least(greatest(coalesce((r->>'confidence')::numeric, 0), 0), 1); c.needs_review := coalesce((r->>'needs_review')::boolean, false); c.review_reason := left(r->>'reason', 120);
      c.evidence := coalesce(r->'evidence', '[]'); c.summary := left(r->>'summary', 300); c.is_spam := coalesce((r->>'spam')::boolean, false); c.classified_by := 'rules';
    end if;
  elsif c.category = cat then c.evidence := coalesce(r->'evidence', '[]'); c.summary := left(r->>'summary', 300); end if;
  if not c.course_locked and crs is not null and c.category = 'admissions' then c.course := crs; end if;
  if c.category = 'admissions' and jsonb_typeof(r->'topics') = 'array' then c.topics := (select coalesce(array_agg(distinct x), '{}') from (select unnest(c.topics) x union select jsonb_array_elements_text(r->'topics')) y); end if;

  -- The lead of this contact: the one staff chose, else the one with this number. Two different ones: a person decides.
  select * into l from public.leads where id = c.lead_id;
  m := app.mobile(c.phone);
  if l.id is null and not c.lead_locked and m is not null then
    ids := array(select id from public.leads where mobile = m or whatsapp = m limit 5);
    if cardinality(ids) = 1 then select * into l from public.leads where id = ids[1]; c.lead_id := l.id;
    elsif cardinality(ids) > 1 then c.needs_review := true; c.review_reason := 'Two leads have this number. Choose the right one'; end if;
  end if;
  if l.id is null and c.category = 'admissions' and not c.needs_review and not c.is_spam then
    if c.lead_id is not null or exists (select 1 from public.trash_items t where t.kind = 'lead' and t.data->'leads'->0->>'mobile' = m) then
      c.needs_review := true; c.review_reason := 'The lead of this contact was deleted. Restore it or create a new one';
    elsif m is null then c.needs_review := true; c.review_reason := 'No Indian mobile number. Add it to create the lead';
    else
      if app.my_role() = 'caller' then own := auth.uid(); else
        select (value)::text::boolean into auto from public.app_settings where key = 'auto_assign'; if coalesce(auto, false) then own := app.next_caller(); end if; end if;
      insert into public.leads (full_name, mobile, whatsapp, source, preferred_channel, priority, course, owner_id, stage, notes, created_by)
        values (left(coalesce(nullif(btrim(c.display_name), ''), 'WhatsApp ' || right(m, 4)), 80), m, m, 'WhatsApp', 'WhatsApp', 'hot', c.course, own, case when own is null then 'new' else 'assigned' end::public.lead_stage, 'WhatsApp: ' || c.summary, auth.uid())
        on conflict (mobile) do nothing returning * into l;
      if l.id is not null then
        insert into public.activities (lead_id, actor_id, actor_name, kind, summary) values (l.id, auth.uid(), coalesce(app.actor_name(), 'WhatsApp'), 'created', 'Lead created from a WhatsApp chat');
        if own is not null then insert into public.activities (lead_id, actor_name, kind, summary, meta) values (l.id, 'System', 'assigned', 'Assigned to ' || app.uname(own), jsonb_build_object('to', own)); end if;
      else select * into l from public.leads where mobile = m; end if;
      c.lead_id := l.id;
    end if;
  end if;
  -- Owner and stage of a lead stay as they are. Only an empty course is filled.
  if l.id is not null and c.category = 'admissions' and not c.needs_review then
    if l.course is null and c.course is not null then update public.leads set course = c.course where id = l.id; end if;
    if old.lead_id is distinct from l.id or old.course is distinct from c.course or old.category <> 'admissions' then
      insert into public.activities (lead_id, actor_name, kind, summary) values (l.id, 'WhatsApp', 'whatsapp', 'WhatsApp enquiry' || coalesce(' about ' || c.course, '')); end if;
  end if;
  c.dept := app.wa_dept(c.category);
  update public.wa_conversations set category = c.category, course = c.course, topics = c.topics, summary = c.summary, evidence = c.evidence, confidence = c.confidence, needs_review = c.needs_review, review_reason = case when c.needs_review then c.review_reason end,
    is_spam = c.is_spam, classified_by = c.classified_by, lead_id = c.lead_id, dept = c.dept, classified_upto = c.classified_upto, updated_at = now() where id = c.id;
  if c.needs_review then if not old.needs_review then perform app.wa_notify(c, 'Check a WhatsApp chat'); end if;
  elsif c.category <> 'unclear' then perform app.wa_notify(c, case when old.lead_id is null and c.category = 'admissions' then 'New WhatsApp enquiry' else 'WhatsApp message' end); end if;
end $$;

-- What the rules need: recent messages of one chat. For the receiving function and for paste.
create function app.wa_context(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('conv', c.id, 'upto', coalesce((select max(id) from public.wa_messages where conv_id = c.id and direction = 'in'), 0), 'done_upto', c.classified_upto,
    'enrolled', coalesce((select l.stage = 'enrolled' from public.leads l where l.id = c.lead_id or l.mobile = app.mobile(c.phone) order by l.id = c.lead_id desc limit 1), false),
    'courses', (select jsonb_agg(name) from public.courses),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('body', body, 'kind', kind, 'at', sent_at, 'direction', direction) order by sent_at, id), '[]') from
      (select * from public.wa_messages where conv_id = c.id and direction = 'in' and sent_at > coalesce(c.last_in_at, now()) - interval '30 days' order by sent_at desc, id desc limit 12) x))
  from public.wa_conversations c where c.id = p_id
$$;

-- One event from the official connection. Safe to receive twice. Nothing older than the connection is imported.
create function public.wa_incoming(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare ph text := app.mobile(p->>'number'); dg text := regexp_replace(coalesce(p->>'number', ''), '\D', '', 'g'); who text; cid uuid; own boolean := coalesce(p->>'direction', 'in') = 'out'; ts timestamptz := least(coalesce(to_timestamp(nullif(p->>'ts', '')::double precision), now()), now()); had uuid;
begin
  if nullif(p->>'id', '') is null then return '{"status":"ignored"}'; end if;
  ph := coalesce(ph, case when char_length(dg) between 8 and 15 then '+' || dg end);
  who := coalesce(ph, 'id:' || nullif(left(p->>'sender_id', 120), ''));
  if who is null then return '{"status":"ignored"}'; end if;
  if ph is not null and exists (select 1 from public.users where whatsapp_number = ph and removed_at is null) then return '{"status":"team"}'; end if;     -- staff chats are not stored
  select conv_id into had from public.wa_messages where provider_id = p->>'id';
  if had is null then
    if own and not exists (select 1 from public.wa_conversations where contact = who) then return '{"status":"ignored"}'; end if;                       -- the business wrote first to someone unknown
    insert into public.wa_conversations (contact, phone, display_name, source) values (who, ph, case when not own then left(nullif(btrim(p->>'name'), ''), 80) end, 'connected')
      on conflict (contact) do update set source = 'connected', display_name = coalesce(public.wa_conversations.display_name, excluded.display_name) returning id into cid;
    insert into public.wa_messages (conv_id, direction, kind, body, provider_id, sender_name, observed, sent_at)
      values (cid, case when own then 'out' else 'in' end, left(coalesce(p->>'kind', 'text'), 20), left(coalesce(nullif(btrim(p->>'text'), ''), '[Message]'), 4000), p->>'id', case when own then 'Business App' end, own, ts) on conflict (provider_id) do nothing;
    if found then update public.wa_conversations set last_message_at = greatest(last_message_at, ts), last_in_at = case when own then last_in_at else greatest(last_in_at, ts) end, done = own, updated_at = now() where id = cid; end if;
  else cid := had; end if;
  return app.wa_context(cid) || jsonb_build_object('status', case when had is null then 'saved' else 'already_received' end);
end $$;
create function public.wa_classified(p_conv uuid, p_result jsonb, p_upto bigint) returns void language sql security definer set search_path = '' as $$ select app.wa_apply(p_conv, p_result, p_upto) $$;

-- Paste chat: staff bring in one conversation by hand.
create function public.wa_paste(p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare ph text := app.mobile(p->>'phone'); nm text := left(nullif(btrim(p->>'name'), ''), 80); who text; cid uuid; x jsonb; n int := 0; at timestamptz; dir text;
begin
  if not app.wa_staff() then raise exception 'Only Calling, Managers and Admin can add chats.' using errcode = '42501'; end if;
  if nullif(btrim(p->>'phone'), '') is not null and ph is null then raise exception 'Enter a 10-digit Indian mobile number, or leave it empty.' using errcode = 'P0001', hint = 'phone'; end if;
  if jsonb_typeof(p->'messages') is distinct from 'array' or jsonb_array_length(p->'messages') not between 1 and 200 then raise exception 'Paste the chat first (up to 200 messages).' using errcode = 'P0001', hint = 'text'; end if;
  who := coalesce(ph, 'paste:' || md5(lower(coalesce(nm, '')) || '|' || coalesce(p->'messages'->0->>'at', '') || '|' || (p->'messages'->0->>'body')));
  select id into cid from public.wa_conversations where contact = who;
  if cid is not null and not app.wa_can_see(cid) then raise exception 'This contact already has a chat that another person handles. Ask your Manager.' using errcode = 'P0001'; end if;
  if cid is null then insert into public.wa_conversations (contact, phone, display_name, source, created_by) values (who, ph, nm, 'pasted', auth.uid()) returning id into cid; end if;
  for x in select * from jsonb_array_elements(p->'messages') loop
    if nullif(btrim(x->>'body'), '') is null then continue; end if;
    dir := case when x->>'direction' = 'out' then 'out' else 'in' end; at := least(coalesce(nullif(x->>'at', '')::timestamptz, now()), now());
    if exists (select 1 from public.wa_messages where conv_id = cid and direction = dir and body = left(btrim(x->>'body'), 4000) and (nullif(x->>'at', '') is null or abs(extract(epoch from sent_at - at)) < 180)) then continue; end if;
    insert into public.wa_messages (conv_id, direction, body, sender_name, sent_at) values (cid, dir, left(btrim(x->>'body'), 4000), left(x->>'sender', 80), at); n := n + 1;
  end loop;
  update public.wa_conversations c set last_message_at = (select max(sent_at) from public.wa_messages where conv_id = cid), last_in_at = (select max(sent_at) from public.wa_messages where conv_id = cid and direction = 'in'),
    display_name = coalesce(c.display_name, nm), done = case when n > 0 then false else c.done end, updated_at = now() where id = cid;
  return app.wa_context(cid) || jsonb_build_object('added', n);
end $$;
create function public.wa_paste_classified(p_conv uuid, p_result jsonb, p_upto bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (app.wa_staff() and app.wa_can_see(p_conv)) then raise exception 'You cannot open this chat.' using errcode = '42501'; end if;
  perform app.wa_apply(p_conv, p_result, least(p_upto, (select max(id) from public.wa_messages where conv_id = p_conv)));
end $$;

create function app.wa_edit(p_id uuid) returns public.wa_conversations language plpgsql security definer set search_path = '' as $$
declare c public.wa_conversations;
begin
  if not app.wa_can_see(p_id) then raise exception 'You cannot open this chat.' using errcode = '42501'; end if;
  select * into c from public.wa_conversations where id = p_id for update; return c;
end $$;
create function app.wa_audit(c public.wa_conversations, p_action text, p_changes jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes) values (auth.uid(), app.actor_name(), p_action, 'whatsapp_chat', c.id::text, coalesce(c.display_name, c.phone, 'WhatsApp contact'), p_changes) $$;

-- Staff decision. It is locked, so later messages do not change it.
create function public.wa_review(p_id uuid, p_category text, p_course text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.wa_conversations := app.wa_edit(p_id); crs text := nullif(p_course, ''); n public.wa_conversations;
begin
  if p_category is null or p_category not in ('admissions','student','jobs','partner','unclear') then raise exception 'Choose a category.' using errcode = 'P0001'; end if;
  if crs is not null and not exists (select 1 from public.courses where name = crs) then raise exception 'Choose a course from the list.' using errcode = 'P0001'; end if;
  update public.wa_conversations set category = p_category, course = crs, dept = app.wa_dept(p_category), needs_review = false, review_reason = null, is_spam = false, classified_by = 'staff', category_locked = true, course_locked = true, updated_at = now() where id = p_id returning * into n;
  if p_category = 'admissions' and crs is not null then update public.leads set course = crs where id = c.lead_id and course is null; end if;
  if (c.category, c.course) is distinct from (n.category, n.course) or c.needs_review then perform app.wa_audit(c, 'whatsapp_chat_reviewed', jsonb_build_object('from', c.category, 'to', n.category, 'course_from', c.course, 'course_to', n.course)); end if;
  if c.dept is distinct from n.dept and n.category not in ('unclear', 'admissions') then perform app.wa_notify(n, 'WhatsApp chat for your department'); end if;
end $$;
create function public.wa_make_lead(p_id uuid, p_name text, p_mobile text) returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.wa_conversations := app.wa_edit(p_id); lid uuid;
begin
  if not app.wa_staff() then raise exception 'Only Calling, Managers and Admin can create leads.' using errcode = '42501'; end if;
  if exists (select 1 from public.leads where id = c.lead_id) then raise exception 'This chat already has a lead.' using errcode = 'P0001'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Enter the name.' using errcode = 'P0001'; end if;
  lid := public.lead_create(jsonb_build_object('full_name', left(btrim(p_name), 80), 'mobile', p_mobile, 'course', c.course, 'source', 'WhatsApp', 'preferred_channel', 'WhatsApp', 'priority', 'hot', 'notes', coalesce('WhatsApp: ' || c.summary, '')));
  update public.wa_conversations set lead_id = lid, lead_locked = true, category = 'admissions', dept = 'calling', category_locked = true, needs_review = false, review_reason = null, classified_by = 'staff', phone = coalesce(phone, app.mobile(p_mobile)), display_name = coalesce(display_name, btrim(p_name)), updated_at = now() where id = p_id;
  perform app.wa_audit(c, 'whatsapp_chat_lead_created', jsonb_build_object('lead', lid)); return lid;
end $$;
-- Link to the right lead. If that lead already has a chat and this one was pasted, the two chats become one. A duplicate lead can go to Trash (30 days).
create function public.wa_link(p_id uuid, p_lead uuid, p_trash_old boolean default false) returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.wa_conversations := app.wa_edit(p_id); l public.leads := app.lead_check(p_lead); o public.wa_conversations; res uuid := p_id;
begin
  if c.lead_id = p_lead then return p_id; end if;
  select * into o from public.wa_conversations where lead_id = p_lead and id <> p_id order by last_message_at desc nulls last limit 1 for update;
  if p_trash_old and c.lead_id is not null and exists (select 1 from public.leads where id = c.lead_id) then perform public.trash_delete('lead', array[c.lead_id::text]); end if;
  if o.id is not null and c.source = 'pasted' then
    update public.wa_messages set conv_id = o.id where conv_id = c.id; delete from public.wa_conversations where id = c.id; res := o.id;
    update public.wa_conversations set last_message_at = greatest(o.last_message_at, c.last_message_at), last_in_at = greatest(o.last_in_at, c.last_in_at), done = false, updated_at = now() where id = o.id;
  else update public.wa_conversations set lead_id = p_lead, lead_locked = true, needs_review = case when review_reason ~ '(Two leads|deleted|No Indian)' then false else needs_review end, updated_at = now() where id = p_id;
    update public.wa_conversations set review_reason = null where id = p_id and not needs_review; end if;
  perform app.log(p_lead, 'whatsapp', 'WhatsApp chat linked to this lead');
  perform app.wa_audit(c, 'whatsapp_chat_linked', jsonb_build_object('from', c.lead_id, 'to', p_lead, 'merged', res <> p_id, 'old_lead_to_trash', p_trash_old)); return res;
end $$;
create function public.wa_done(p_id uuid, p_done boolean) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.wa_edit(p_id); update public.wa_conversations set done = coalesce(p_done, true), updated_at = now() where id = p_id; end $$;
create function public.wa_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.wa_conversations := app.wa_edit(p_id);
begin
  if app.my_role() not in ('admin','manager') then raise exception 'Only Admin or a Manager can delete a chat.' using errcode = '42501'; end if;
  delete from public.wa_conversations where id = p_id; perform app.wa_audit(c, 'whatsapp_chat_deleted', '{}');
end $$;
create function public.wa_list() returns table (id uuid, name text, phone text, category text, course text, summary text, needs_review boolean, review_reason text, is_spam boolean, done boolean, source text, lead_id uuid, last_message_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, coalesce(l.full_name, c.display_name, c.phone, 'Unknown contact'), c.phone, c.category, c.course, c.summary, c.needs_review, c.review_reason, c.is_spam, c.done, c.source, l.id, c.last_message_at
  from public.wa_conversations c left join public.leads l on l.id = c.lead_id where app.wa_can_see(c.id) order by c.done, c.needs_review desc, c.last_message_at desc nulls last limit 500 $$;
create function public.wa_state() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('paste', app.wa_staff(), 'use', app.wa_staff() or (app.is_active_user() and exists (select 1 from public.wa_conversations c where app.wa_can_see(c.id))),
    'connected', exists (select 1 from public.wa_conversations where source = 'connected'), 'last_event', (select max(m.created_at) from public.wa_messages m where m.provider_id is not null),
    'todo', case when app.is_active_user() then (select count(*) from public.wa_conversations c where not c.done and (c.needs_review or c.category <> 'unclear') and app.wa_can_see(c.id)) else 0 end) $$;

-- Deleted forever: the lead's chat goes too.
create function app.wa_purge() returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from public.wa_conversations c where c.lead_id::text = old.entity_id and not exists (select 1 from public.leads l where l.id = c.lead_id); return null; end $$;
create trigger wa_purge after delete on public.trash_items for each row when (old.kind = 'lead') execute function app.wa_purge();

do $$ declare f text; begin
  foreach f in array array['wa_incoming(jsonb)','wa_classified(uuid,jsonb,bigint)'] loop execute 'revoke execute on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['wa_paste(jsonb)','wa_paste_classified(uuid,jsonb,bigint)','wa_review(uuid,text,text)','wa_make_lead(uuid,text,text)','wa_link(uuid,uuid,boolean)','wa_done(uuid,boolean)','wa_delete(uuid)','wa_list()','wa_state()'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
end $$;
