-- 0020: the official WhatsApp connection for +91 81206 94235 (Meta Embedded Signup, Coexistence). Receive only: nothing here can send.
-- States: not connected -> setup in progress -> awaiting test message -> connected; needs attention when a problem is confirmed.

create table app.wa_connection (
  id int primary key default 1 check (id = 1),
  number text not null default '+918120694235',                                -- the only number the CRM accepts
  state text not null default 'not_connected' check (state in ('not_connected','awaiting_test','connected','needs_attention')),
  via text check (via in ('meta','partner')), waba_id text, phone_number_id text, verified_name text,
  token_enc text,                                                              -- encrypted by the receiving function; the key is not in the database
  connected_by uuid references public.users on delete set null, onboarded_at timestamptz, first_event_at timestamptz, last_event_at timestamptz,
  paused boolean not null default false, lead_mode text not null default 'review' check (lead_mode in ('review','auto')),
  error_code text, error_at timestamptz, checked_at timestamptz, updated_at timestamptz not null default now()
);
insert into app.wa_connection (id) values (1);
create table app.wa_attempts (
  id uuid primary key default gen_random_uuid(), admin_id uuid not null references public.users on delete cascade,
  status text not null default 'open' check (status in ('open','finishing','done','failed','cancelled','expired','replaced')), reason text, step text,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '30 minutes'
);
alter table app.wa_connection enable row level security; alter table app.wa_attempts enable row level security;
revoke all on app.wa_connection, app.wa_attempts from public, anon, authenticated;

create function app.wa_conn_audit(p_action text, p_changes jsonb default '{}', p_actor uuid default auth.uid()) returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
  values (p_actor, coalesce((select full_name from public.users where id = p_actor), 'WhatsApp'), p_action, 'whatsapp_connection', '1', '+918120694235', p_changes) $$;
create function app.wa_admin() returns void language plpgsql stable security definer set search_path = '' as $$
begin if not app.is_admin() then raise exception 'Only an Admin can manage the WhatsApp connection.' using errcode = '42501'; end if; end $$;

-- ---------- Setup, always as the signed-in Admin ----------
create function public.wa_connect_start() returns uuid language plpgsql security definer set search_path = '' as $$
declare i uuid;
begin
  perform app.wa_admin();
  update app.wa_attempts set status = case when expires_at < now() then 'expired' else 'replaced' end where status in ('open','finishing');   -- one setup at a time; an unfinished one is replaced
  insert into app.wa_attempts (admin_id) values (auth.uid()) returning id into i; return i;
end $$;
-- Taken once, by the Admin who started it, within 30 minutes.
create function public.wa_connect_use(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a app.wa_attempts;
begin
  perform app.wa_admin(); select * into a from app.wa_attempts where id = p_id for update;
  if a.id is null or a.admin_id <> auth.uid() then raise exception 'not_yours' using errcode = 'P0001'; end if;
  if a.status = 'open' and a.expires_at < now() then raise exception 'expired' using errcode = 'P0001'; end if;
  if a.status <> 'open' then raise exception 'used' using errcode = 'P0001'; end if;
  update app.wa_attempts set status = 'finishing' where id = p_id;
end $$;
create function public.wa_connect_end(p_id uuid, p_reason text, p_step text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.wa_admin();
  update app.wa_attempts set status = case when p_reason = 'cancelled' then 'cancelled' when p_reason = 'expired' then 'expired' else 'failed' end, reason = left(regexp_replace(p_reason, '[^a-z_]', '', 'g'), 40), step = left(regexp_replace(coalesce(p_step, ''), '[^A-Za-z0-9_ ]', '', 'g'), 60)
    where id = p_id and admin_id = auth.uid() and status in ('open','finishing');
end $$;
create function public.wa_connect_admin() returns void language plpgsql stable security definer set search_path = '' as $$ begin perform app.wa_admin(); end $$;
create function public.wa_connect_set(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare o app.wa_connection;
begin
  perform app.wa_admin(); select * into o from app.wa_connection where id = 1 for update;
  update app.wa_connection set paused = coalesce((p->>'paused')::boolean, paused), lead_mode = coalesce(p->>'lead_mode', lead_mode), updated_at = now() where id = 1;
  perform app.wa_conn_audit('whatsapp_connection_changed', jsonb_strip_nulls(jsonb_build_object('paused', p->'paused', 'lead_mode', p->'lead_mode')));
end $$;
-- What the screen shows. Staff: state and last message. Admin: also details, never the token.
create function public.wa_connection() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c app.wa_connection; a app.wa_attempts; st text; v jsonb;
begin
  if not app.is_active_user() then return null; end if;
  select * into c from app.wa_connection where id = 1; select * into a from app.wa_attempts order by created_at desc limit 1;
  st := case when c.state in ('not_connected') and a.status in ('open','finishing') and a.expires_at > now() then 'in_progress' else c.state end;
  v := jsonb_build_object('state', st, 'number', c.number, 'paused', c.paused, 'last_event', c.last_event_at);
  if app.is_admin() then v := v || jsonb_build_object('via', c.via, 'name', c.verified_name, 'error', c.error_code, 'error_at', c.error_at, 'checked_at', c.checked_at, 'onboarded_at', c.onboarded_at, 'first_event', c.first_event_at, 'lead_mode', c.lead_mode,
    'by', (select full_name from public.users where id = c.connected_by),
    'attempt', case when a.id is null then null else jsonb_build_object('status', case when a.status in ('open','finishing') and a.expires_at < now() then 'expired' else a.status end, 'reason', a.reason, 'step', a.step, 'at', a.created_at) end); end if;
  return v;
end $$;

-- ---------- Used only by the receiving function ----------
create function public.wa_conn_save(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare a app.wa_attempts;
begin
  select * into a from app.wa_attempts where id = (p->>'attempt')::uuid for update;
  if a.id is null or a.status <> 'finishing' then raise exception 'used' using errcode = 'P0001'; end if;
  if p->>'via' = 'meta' and (app.mobile(p->>'number') is distinct from (select number from app.wa_connection where id = 1) or nullif(p->>'token_enc', '') is null) then raise exception 'wrong_number' using errcode = 'P0001'; end if;
  update app.wa_connection set state = 'awaiting_test', via = p->>'via', waba_id = p->>'waba', phone_number_id = p->>'phone_id', verified_name = left(p->>'name', 120), token_enc = p->>'token_enc', connected_by = a.admin_id,
    onboarded_at = now(), first_event_at = null, paused = false, error_code = null, error_at = null, checked_at = now(), updated_at = now() where id = 1;      -- stored chats, leads and corrections are not touched
  update app.wa_attempts set status = 'done' where id = a.id;
  perform app.wa_conn_audit('whatsapp_connection_set_up', jsonb_build_object('via', p->>'via'), a.admin_id);
end $$;
create function public.wa_conn_secret() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('state', state, 'number', number, 'via', via, 'waba', waba_id, 'phone_id', phone_number_id, 'token_enc', token_enc, 'paused', paused) from app.wa_connection where id = 1 $$;
-- Result of a check, or news from Meta. A confirmed problem shows as "needs attention"; the Admin is told once.
create function public.wa_conn_health(p_code text, p_checked boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare c app.wa_connection; code text := nullif(left(regexp_replace(coalesce(p_code, ''), '[^A-Za-z_]', '', 'g'), 60), '');
begin
  select * into c from app.wa_connection where id = 1 for update; if c.state = 'not_connected' then return; end if;
  update app.wa_connection set checked_at = case when p_checked then now() else checked_at end, updated_at = now(), error_code = code, error_at = case when code is null then null when code is distinct from c.error_code then now() else c.error_at end,
    state = case when code is not null then 'needs_attention' when c.state = 'needs_attention' then case when first_event_at is null then 'awaiting_test' else 'connected' end else state end where id = 1;
  if code is not null and code is distinct from c.error_code then
    insert into public.notifications (user_id, kind, title, link) select id, 'lead', 'WhatsApp chats need attention', '/whatsapp/connect' from public.users where role = 'admin' and is_active and removed_at is null;
    perform app.wa_conn_audit('whatsapp_connection_problem', jsonb_build_object('code', code), null);
  end if;
end $$;
create function public.wa_conn_remove(p_admin uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update app.wa_connection set state = 'not_connected', via = null, waba_id = null, phone_number_id = null, verified_name = null, token_enc = null, onboarded_at = null, first_event_at = null, paused = false, error_code = null, error_at = null, updated_at = now() where id = 1;
  perform app.wa_conn_audit('whatsapp_connection_removed', '{}', p_admin);
end $$;
-- Is this event for our number? Anything else is dropped before it is stored.
create function public.wa_gate(p_waba text, p_phone_id text, p_number text) returns text language plpgsql security definer set search_path = '' as $$
declare c app.wa_connection;
begin
  select * into c from app.wa_connection where id = 1;
  if c.state = 'not_connected' then return 'not_connected'; end if;
  if app.mobile(p_number) is distinct from c.number then return 'other_number'; end if;
  if c.phone_number_id is null and c.via = 'partner' then update app.wa_connection set phone_number_id = p_phone_id, waba_id = coalesce(waba_id, p_waba) where id = 1;      -- a partner's first event names our number
  elsif c.phone_number_id is distinct from p_phone_id or (c.waba_id is not null and c.waba_id is distinct from p_waba) then return 'other_number'; end if;
  return case when c.paused then 'paused' else 'ok' end;
end $$;


-- Stored first, sorted after. Old chats are never imported. A message that arrives late does not reopen or close a chat.
CREATE OR REPLACE FUNCTION public.wa_incoming(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ph text := app.mobile(p->>'number'); dg text := regexp_replace(coalesce(p->>'number', ''), '\D', '', 'g'); who text; cid uuid; cn app.wa_connection; own boolean := coalesce(p->>'direction', 'in') = 'out'; ts timestamptz := least(coalesce(to_timestamp(nullif(p->>'ts', '')::double precision), now()), now()); had uuid;
begin
  select * into cn from app.wa_connection where id = 1;
  if nullif(p->>'id', '') is null then return '{"status":"ignored"}'; end if;
  if cn.onboarded_at is not null and ts < cn.onboarded_at - interval '10 minutes' then return '{"status":"older"}'; end if;
  ph := coalesce(ph, case when char_length(dg) between 8 and 15 then '+' || dg end);
  who := coalesce(ph, 'id:' || nullif(left(p->>'sender_id', 120), ''));
  if who is null then return '{"status":"ignored"}'; end if;
  if ph is not null and cn.first_event_at is not null and exists (select 1 from public.users where whatsapp_number = ph and removed_at is null) then return '{"status":"team"}'; end if;     -- staff chats are not stored, except the first test message
  select conv_id into had from public.wa_messages where provider_id = p->>'id';
  if had is null then
    if own and not exists (select 1 from public.wa_conversations where contact = who) then return '{"status":"ignored"}'; end if;                       -- the business wrote first to someone unknown
    insert into public.wa_conversations (contact, phone, display_name, source) values (who, ph, case when not own then left(nullif(btrim(p->>'name'), ''), 80) end, 'connected')
      on conflict (contact) do update set source = 'connected', display_name = coalesce(public.wa_conversations.display_name, excluded.display_name) returning id into cid;
    insert into public.wa_messages (conv_id, direction, kind, body, provider_id, sender_name, observed, sent_at)
      values (cid, case when own then 'out' else 'in' end, left(coalesce(p->>'kind', 'text'), 20), left(coalesce(nullif(btrim(p->>'text'), ''), '[Message]'), 4000), p->>'id', case when own then 'Business App' end, own, ts) on conflict (provider_id) do nothing;
    if found then update public.wa_conversations set last_message_at = greatest(last_message_at, ts), last_in_at = case when own then last_in_at else greatest(last_in_at, ts) end, done = case when last_message_at is null or ts >= last_message_at then own else done end, updated_at = now() where id = cid;
      if not own then update app.wa_connection set last_event_at = greatest(last_event_at, now()), first_event_at = coalesce(first_event_at, now()), state = 'connected', error_code = null, error_at = null where id = 1 and state <> 'not_connected'; end if; end if;
  else cid := had; end if;
  return app.wa_context(cid) || jsonb_build_object('status', case when had is null then 'saved' else 'already_received' end);
end $function$;

-- Pilot: a live chat that looks like an admissions enquiry waits for staff to confirm, until the Admin allows automatic leads.
CREATE OR REPLACE FUNCTION app.wa_apply(p_id uuid, r jsonb, p_upto bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    elsif c.source = 'connected' and (select lead_mode from app.wa_connection where id = 1) = 'review' then
      if not c.category_locked then c.needs_review := true; c.review_reason := 'Looks like a new enquiry. Create the lead if this is right'; end if;
    else
      if app.my_role() = 'caller' then own := auth.uid(); else
        select (value)::text::boolean into auto from public.app_settings where key = 'auto_assign'; if coalesce(auto, false) then own := app.next_caller(); end if;
        if own is null and app.my_role() = 'manager' then own := auth.uid(); end if; end if;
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
end $function$;

-- Sorting failed: the message stays visible as "Classification pending" and staff can try again. Nothing is doubled.
create function public.wa_resort(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.wa_staff() and app.wa_can_see(p_id)) then raise exception 'You cannot open this chat.' using errcode = '42501'; end if;
  return app.wa_context(p_id);
end $$;
drop function public.wa_list();
create function public.wa_list() returns table (id uuid, name text, phone text, category text, course text, summary text, needs_review boolean, review_reason text, is_spam boolean, done boolean, source text, lead_id uuid, last_message_at timestamptz, pending boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, coalesce(l.full_name, c.display_name, c.phone, 'Unknown contact'), c.phone, c.category, c.course, c.summary, c.needs_review, c.review_reason, c.is_spam, c.done, c.source, l.id, c.last_message_at,
    exists (select 1 from public.wa_messages m where m.conv_id = c.id and m.direction = 'in' and m.id > c.classified_upto)
  from public.wa_conversations c left join public.leads l on l.id = c.lead_id where app.wa_can_see(c.id) order by c.done, c.needs_review desc, c.last_message_at desc nulls last limit 500 $$;

CREATE OR REPLACE FUNCTION public.wa_state()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('paste', app.wa_staff(), 'use', app.wa_staff() or (app.is_active_user() and exists (select 1 from public.wa_conversations c where app.wa_can_see(c.id))),
    'live', (select state <> 'not_connected' from app.wa_connection where id = 1),
    'todo', case when app.is_active_user() then (select count(*) from public.wa_conversations c where not c.done and (c.needs_review or c.category <> 'unclear') and app.wa_can_see(c.id)) else 0 end) $function$;

do $$ declare f text; begin
  foreach f in array array['wa_conn_save(jsonb)','wa_conn_secret()','wa_conn_health(text,boolean)','wa_conn_remove(uuid)','wa_gate(text,text,text)'] loop execute 'revoke execute on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['wa_connect_start()','wa_connect_use(uuid)','wa_connect_end(uuid,text,text)','wa_connect_admin()','wa_connect_set(jsonb)','wa_connection()','wa_resort(uuid)','wa_list()'] loop execute 'revoke execute on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  revoke execute on function app.wa_conn_audit(text,jsonb,uuid), app.wa_admin() from public, anon, authenticated;
end $$;
