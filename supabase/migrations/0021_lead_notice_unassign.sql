-- 0021: whoever gets a lead is told. Taking a lead back returns it to New, and its notification goes too, so the name does not stay with someone who can no longer open it.

-- One notice for one lead, one for many.
create function app.lead_given(p_owner uuid, p_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
declare l public.leads; n int := coalesce(cardinality(p_ids), 0);
begin
  if p_owner is null or n = 0 then return; end if;
  if n = 1 then select * into l from public.leads where id = p_ids[1]; perform app.notify(p_owner, 'lead', 'New lead for you: ' || l.full_name, coalesce(l.course, 'No course yet') || ' · ' || l.source, '/leads/' || l.id);
  else perform app.notify(p_owner, 'lead', n || ' new leads for you', 'Open Leads to see them', '/leads'); end if;
end $$;
revoke execute on function app.lead_given(uuid, uuid[]) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.lead_assign(p_ids uuid[], p_owner uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.leads; n int := 0; who text; given uuid[] := '{}';
begin
  if app.my_role() not in ('admin','manager') then raise exception 'Only an Admin or Manager can assign leads.' using errcode = '42501'; end if;
  if p_owner is not null and not app.can_assign_to(p_owner) then raise exception 'You can only assign to your own team.' using errcode = 'P0001'; end if;
  select full_name into who from public.users where id = p_owner;
  for l in select * from public.leads where id = any(p_ids) loop
    if not app.can_see_lead(l.owner_id, l.id) or l.owner_id is not distinct from p_owner then continue; end if;
    update public.leads set owner_id = p_owner, stage = case when stage = 'new' and p_owner is not null then 'assigned' when stage = 'assigned' and p_owner is null then 'new' else stage end, updated_at = now() where id = l.id;
    perform app.log(l.id, 'assigned', case when p_owner is null then 'Moved to Unassigned' else 'Assigned to ' || who end
      || coalesce(' (was ' || (select full_name from public.users where id = l.owner_id) || ')', ''), jsonb_build_object('to', p_owner, 'from', l.owner_id));
    delete from public.notifications where user_id = l.owner_id and kind = 'lead' and link = '/leads/' || l.id;
    n := n + 1; given := given || l.id;
  end loop;
  perform app.lead_given(p_owner, given);
  return n;
end $function$;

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
    perform app.lead_given(owner, array[new_id]);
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
declare r jsonb; i int := 0; made int := 0; dups jsonb := '[]'; bad jsonb := '[]'; seen text[] := '{}'; m text; owner uuid; id uuid; st public.lead_stage; g jsonb := '{}'; o text;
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
    if owner is not null then g := jsonb_set(g, array[owner::text], coalesce(g->owner::text, '[]') || to_jsonb(id)); end if;
  end loop;
  for o in select jsonb_object_keys(g) loop perform app.lead_given(o::uuid, array(select x::uuid from jsonb_array_elements_text(g->o) x)); end loop;
  return jsonb_build_object('created', made, 'duplicates', dups, 'invalid', bad);
end $function$;
