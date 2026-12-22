-- Two identical website posts at the same moment: the second gets "duplicate", never a database error.
create or replace function public.webhook_lead(p_token text, p jsonb, p_ip text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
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
  src := case when p->>'source' in ('Website Popup','Counselling Form','Contact Form','Chat','Call-back','Meta Ad','Google Ad','WhatsApp','Referral','Walk-in') then p->>'source' else 'Website Popup' end;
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
      from public.users where role in ('admin','manager') and is_active;
  end if;
  return jsonb_build_object('status', 'created', 'id', new_id);
end $$;
