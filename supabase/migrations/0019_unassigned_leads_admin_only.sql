-- Unassigned leads are for the Admin only. A lead opens for a person once it is assigned to them (any department).
create or replace function app.can_see_lead(p_owner uuid, p_lead uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (
    app.is_admin()
    or (p_owner is not null and (
      p_owner = auth.uid()
      or (app.my_role() = 'manager' or (app.my_role() = 'caller' and app.in_calling()))
        and (app.can_see_user(p_owner) or exists (select 1 from public.calls c where c.lead_id = p_lead and c.caller_id = auth.uid())))))
$$;

-- Leads and Call queue show in the menu for Calling, and for anyone who has a lead.
create or replace function public.in_calling_me() returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and (app.my_role() <> 'caller' or app.in_calling() or exists (select 1 from public.leads where owner_id = auth.uid())) $$;


CREATE OR REPLACE FUNCTION public.call_queue(p_filter text DEFAULT 'all'::text)
 RETURNS SETOF leads
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with mine as (
    select l.* from public.leads l
    where app.is_active_user() and l.stage not in ('enrolled','lost','not_interested','wrong_number','on_hold')
      and (l.owner_id = auth.uid() or (app.is_admin() and l.owner_id is null)))
  select * from mine
  where case p_filter when 'follow' then next_follow_up_at is not null and next_follow_up_at < (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata'
                      when 'new' then stage in ('new','assigned') and attempts = 0
                      when 'retry' then attempts > 0 and next_follow_up_at is null
                      else next_follow_up_at is null or next_follow_up_at < (date_trunc('day', now() at time zone 'Asia/Kolkata') + interval '1 day') at time zone 'Asia/Kolkata' end
  order by case when next_follow_up_at < now() then 0 when next_follow_up_at is not null then 1 when attempts = 0 then 2 else 3 end,
           next_follow_up_at nulls last, case priority when 'hot' then 0 when 'warm' then 1 else 2 end, created_at
  limit 200
$function$;

-- A Manager who adds a lead without choosing a person gets it, as a Member does. Otherwise it would vanish from their list.
CREATE OR REPLACE FUNCTION public.lead_create(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if owner is null and me = 'manager' then owner := auth.uid(); end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.lead_import(p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if owner is null and app.my_role() = 'manager' then owner := auth.uid(); end if;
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
      nullif(r->>'course', ''), case when r->>'source' in ('Website Popup','Demo Sign-up','Counselling Form','Contact Form','Chat','Call-back','Meta Ad','Google Ad','WhatsApp','Referral','Walk-in','Manual') then r->>'source' else 'CSV Import' end,
      case when lower(r->>'priority') in ('hot','warm','cold') then lower(r->>'priority') else 'warm' end, owner, st,
      case when r->>'next_follow_up' ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$' then ((r->>'next_follow_up') || ' Asia/Kolkata')::timestamptz end,
      nullif(btrim(r->>'notes'), ''), auth.uid()) returning leads.id into id;
    perform app.log(id, 'import', 'Imported from CSV' || coalesce(', assigned to ' || (select full_name from public.users where users.id = owner), ''),
      jsonb_build_object('to', owner));
    made := made + 1;
  end loop;
  return jsonb_build_object('created', made, 'duplicates', dups, 'invalid', bad);
end $function$;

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

-- Names of unassigned leads go to the Admin only.
CREATE OR REPLACE FUNCTION app.wa_notify(c wa_conversations, p_title text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a record; own uuid := (select owner_id from public.leads where id = c.lead_id); lnk text := '/whatsapp?chat=' || c.id;
begin
  for a in select u.id from public.users u where u.is_active and u.removed_at is null and u.id is distinct from auth.uid() and (case
      when c.needs_review then u.role = 'admin' or (u.role = 'manager' and (c.lead_id is null or own is not null))
      when own is not null then u.id = own
      when c.category = 'admissions' then u.role = 'admin'
      else exists (select 1 from public.user_departments d where d.user_id = u.id and d.department_id = c.dept)
        or (u.role in ('admin','manager') and not exists (select 1 from public.user_departments d join public.users x on x.id = d.user_id where d.department_id = c.dept and x.is_active and x.removed_at is null)) end) loop
    if not exists (select 1 from public.notifications where user_id = a.id and link = lnk and read_at is null) then
      insert into public.notifications (user_id, kind, title, link) values (a.id, 'lead', p_title || ': ' || coalesce(c.display_name, c.phone, 'WhatsApp contact'), lnk); end if;
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION public.webhook_lead(p_token text, p jsonb, p_ip text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare h text; m text := app.mobile(p->>'mobile'); l public.leads; owner uuid; auto boolean; src text; new_id uuid; crs text; ref text := nullif(left(p->>'idempotency_key', 80), '');
begin
  select hash into h from app.secrets where key = 'webhook_token';
  if h is null or p_token is null or extensions.crypt(p_token, h) <> h then raise exception 'Wrong key.' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p->>'website', p->>'hp', '')), '') is not null then return jsonb_build_object('status', 'ignored'); end if; -- honeypot: bots fill hidden fields
  if p_ip is not null then
    delete from app.lead_hits where at < now() - interval '1 hour';
    if (select count(*) from app.lead_hits where ip = p_ip and at > now() - interval '10 minutes') >= 15 then raise exception 'Too many requests. Try again in a few minutes.' using errcode = 'P0001', hint = 'rate'; end if;
    insert into app.lead_hits (ip) values (p_ip);
  end if;
  if ref is not null then
    select * into l from public.leads where client_ref = ref;
    if l.id is not null then return jsonb_build_object('status', 'already_received', 'id', l.id); end if;
  end if;
  if m is null then raise exception 'mobile must be a 10-digit Indian number' using errcode = 'P0001'; end if;
  if nullif(btrim(p->>'full_name'), '') is null or char_length(btrim(p->>'full_name')) > 80 then raise exception 'full_name is required (max 80 letters)' using errcode = 'P0001'; end if;
  select * into l from public.leads where mobile = m;
  if l.id is not null then
    if not exists (select 1 from public.activities where lead_id = l.id and kind = 'note' and meta ? 'repeat' and created_at > now() - interval '10 minutes') then
      insert into public.activities (lead_id, actor_name, kind, summary, meta) values (l.id, 'Website', 'note', 'Enquired again via ' || coalesce(nullif(p->>'source', ''), 'website') || coalesce(': ' || left(nullif(btrim(p->>'notes'), ''), 300), ''), jsonb_build_object('repeat', true));
      perform app.notify(l.owner_id, 'lead', 'Repeat enquiry: ' || l.full_name, null, '/leads/' || l.id);
    end if;
    return jsonb_build_object('status', 'duplicate', 'id', l.id);
  end if;
  src := case when p->>'source' in ('Website Popup','Demo Sign-up','Counselling Form','Contact Form','Chat','Call-back','Meta Ad','Google Ad','WhatsApp','Referral','Walk-in') then p->>'source' else 'Website Popup' end;
  crs := case when exists (select 1 from public.courses where name = p->>'course') then p->>'course' end;
  select (value)::text::boolean into auto from public.app_settings where key = 'auto_assign';
  if coalesce(auto, false) then owner := app.next_caller(); end if;
  begin
  insert into public.leads (full_name, mobile, whatsapp, email, city, course, source, source_url, priority, owner_id, stage, notes, client_ref)
  values (left(btrim(p->>'full_name'), 80), m, coalesce(app.mobile(p->>'whatsapp'), m), nullif(lower(left(btrim(p->>'email'), 200)), ''), nullif(left(btrim(p->>'city'), 80), ''), crs, src,
    left(nullif(p->>'source_url', ''), 500), 'hot', owner, case when owner is null then 'new' else 'assigned' end::public.lead_stage, left(nullif(btrim(p->>'notes'), ''), 2000), ref)
  returning id into new_id;
  exception when unique_violation then -- the same person submitted twice at the same moment
    select * into l from public.leads where mobile = m or (ref is not null and client_ref = ref) limit 1;
    return jsonb_build_object('status', case when ref is not null and l.client_ref = ref then 'already_received' else 'duplicate' end, 'id', l.id);
  end;
  insert into public.activities (lead_id, actor_name, kind, summary) values (new_id, 'Website', 'created', 'Lead came in from ' || src || coalesce(' (' || left(nullif(p->>'source_url', ''), 120) || ')', ''));
  if owner is not null then
    insert into public.activities (lead_id, actor_name, kind, summary, meta) values (new_id, 'System', 'assigned', 'Assigned to ' || app.uname(owner), jsonb_build_object('to', owner));
    perform app.notify(owner, 'lead', 'New website lead: ' || btrim(p->>'full_name'), 'Call within 5 minutes', '/leads/' || new_id);
  else
    insert into public.notifications (user_id, kind, title, link) select id, 'lead', 'New unassigned website lead: ' || btrim(p->>'full_name'), '/leads/' || new_id
      from public.users where role = 'admin' and is_active;
  end if;
  return jsonb_build_object('status', 'created', 'id', new_id);
end $function$;

delete from public.notifications n using public.users u, public.leads l
  where u.id = n.user_id and u.role <> 'admin' and l.owner_id is null and n.link = '/leads/' || l.id and n.title like 'New unassigned website lead:%';
