-- 0015: demo sign-up source, fair lead rotation, Admin alert for every new lead, and customer WhatsApp chats (official API).

---------------------------------------------------------------- lead sources
alter table public.leads drop constraint leads_source_check;
alter table public.leads add constraint leads_source_check check (source in ('Website Popup','Demo Sign-up','Counselling Form','Contact Form','Chat','Call-back','Meta Ad','Google Ad','WhatsApp','Referral','Walk-in','CSV Import','Manual'));
do $$ declare f record; begin
  for f in select oid from pg_proc where pronamespace = 'public'::regnamespace and proname in ('webhook_lead','lead_import') and prosrc like '%''Counselling Form'',''Contact Form''%' loop
    execute replace(pg_get_functiondef(f.oid), '''Counselling Form'',''Contact Form''', '''Demo Sign-up'',''Counselling Form'',''Contact Form''');
  end loop;
end $$;

-- Rotation: only members who can open leads (Calling, or no department yet). Before, every member was in it.
create or replace function app.next_caller() returns uuid language sql stable security definer set search_path = '' as $$
  select u.id from public.users u
  where u.role = 'caller' and u.is_active and u.removed_at is null and not u.is_sample
    and (exists (select 1 from public.user_departments d where d.user_id = u.id and d.department_id = 'calling') or not exists (select 1 from public.user_departments d where d.user_id = u.id))
  order by (select count(*) from public.activities a where a.kind = 'assigned' and a.meta->>'to' = u.id::text and a.created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'),
           (select count(*) from public.leads l where l.owner_id = u.id and l.stage not in ('enrolled','lost','not_interested','wrong_number')), u.created_at
  limit 1
$$;

-- Admin hears about every lead that arrives by itself (sheet, website, WhatsApp). Unassigned ones already notify Admin.
create function app.lead_arrived() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, kind, title, body, link)
    select id, 'lead', 'New lead: ' || new.full_name, 'From ' || new.source || ', given to ' || app.uname(new.owner_id), '/leads/' || new.id from public.users where role = 'admin' and is_active and id <> new.owner_id;
  return null;
end $$;
create trigger lead_arrived after insert on public.leads for each row
  when (auth.uid() is null and new.owner_id is not null and not new.is_sample and current_setting('crm.trash', true) is distinct from '1') execute function app.lead_arrived();

---------------------------------------------------------------- WhatsApp chats with leads
-- Linked by mobile number, so a deleted and restored lead gets its chat back.
create table public.wa_chats (
  id bigint generated always as identity primary key,
  mobile text not null, direction text not null check (direction in ('in','out')), kind text not null default 'text', body text not null,
  provider_id text unique, sender_id uuid references public.users on delete set null, sender_name text,
  status text not null default 'received' check (status in ('received','queued','sending','sent','delivered','read','failed')),
  error text, done boolean not null default false, tries int not null default 0, claimed_at timestamptz, created_at timestamptz not null default now()
);
create index wa_chats_mobile_idx on public.wa_chats (mobile, id desc);
create index wa_chats_queue_idx on public.wa_chats (id) where status in ('queued','sending');
create index wa_chats_waiting_idx on public.wa_chats (mobile) where direction = 'in' and not done;
alter table public.wa_chats enable row level security;
revoke all on public.wa_chats from anon, authenticated;
grant select on public.wa_chats to authenticated;
create function app.can_see_chat(p_mobile text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_admin() or exists (select 1 from public.leads l where l.mobile = p_mobile and app.can_see_lead(l.owner_id, l.id))
$$;
create policy "see chats of my leads" on public.wa_chats for select to authenticated using (app.can_see_chat(mobile));

create function app.wa_chat_follow() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.wa_chats set mobile = new.mobile where mobile = old.mobile; return null; end $$;
create trigger wa_chat_follow after update of mobile on public.leads for each row when (old.mobile <> new.mobile) execute function app.wa_chat_follow();
-- Deleted forever: the chat goes too (a restore puts the lead back first, so its chat stays).
create function app.wa_chat_purge() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.wa_chats c where c.mobile in (select x->>'mobile' from jsonb_array_elements(coalesce(old.data->'leads', '[]')) x) and not exists (select 1 from public.leads l where l.mobile = c.mobile);
  return null;
end $$;
create trigger wa_chat_purge after delete on public.trash_items for each row when (old.kind = 'lead') execute function app.wa_chat_purge();

-- One message from Meta. Direction 'out' = sent by hand from the WhatsApp Business app on the phone.
create function public.wa_incoming(p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare n text := app.mobile(p->>'number'); num text; l public.leads; owner uuid; auto boolean; nm text; txt text := left(coalesce(nullif(btrim(p->>'text'), ''), '[Message]'), 4000); a record; made boolean := false;
begin
  num := coalesce(n, '+' || left(regexp_replace(coalesce(p->>'number', ''), '\D', '', 'g'), 15));
  if num = '+' or nullif(p->>'id', '') is null then return 'ignored'; end if;
  insert into public.wa_chats (mobile, direction, kind, body, provider_id, sender_name, status, created_at)
    values (num, case when p->>'direction' = 'out' then 'out' else 'in' end, left(coalesce(p->>'kind', 'text'), 20), txt, p->>'id', case when p->>'direction' = 'out' then 'WhatsApp app' end,
      case when p->>'direction' = 'out' then 'sent' else 'received' end, least(coalesce(to_timestamp(nullif(p->>'ts', '')::double precision), now()), now())) on conflict (provider_id) do nothing;
  if not found then return 'already_received'; end if;
  if p->>'direction' = 'out' then update public.wa_chats set done = true where mobile = num and direction = 'in' and not done; return 'saved'; end if;
  if exists (select 1 from public.users where whatsapp_number = num) then return 'team'; end if;
  select * into l from public.leads where mobile = num;
  if l.id is null and n is not null then
    select (value)::text::boolean into auto from public.app_settings where key = 'auto_assign';
    if coalesce(auto, false) then owner := app.next_caller(); end if;
    nm := left(coalesce(nullif(btrim(p->>'name'), ''), 'WhatsApp ' || right(num, 4)), 80);
    insert into public.leads (full_name, mobile, whatsapp, source, source_url, preferred_channel, priority, owner_id, stage, notes)
      values (nm, num, num, 'WhatsApp', left(nullif(p->>'ad_url', ''), 500), 'WhatsApp', 'hot', owner, case when owner is null then 'new' else 'assigned' end::public.lead_stage, 'First message: ' || left(txt, 500))
      on conflict (mobile) do nothing returning * into l;
    made := l.id is not null;
    if not made then select * into l from public.leads where mobile = num; end if;
    if made then
      insert into public.activities (lead_id, actor_name, kind, summary) values (l.id, 'WhatsApp', 'created', 'Lead came in from WhatsApp');
      if owner is not null then insert into public.activities (lead_id, actor_name, kind, summary, meta) values (l.id, 'System', 'assigned', 'Assigned to ' || app.uname(owner), jsonb_build_object('to', owner)); end if;
    end if;
  end if;
  for a in select id from public.users where is_active and removed_at is null and (case when l.owner_id is not null then id = l.owner_id when l.id is null then role = 'admin' else role in ('admin','manager') end) loop
    if not exists (select 1 from public.notifications where user_id = a.id and kind = 'lead' and read_at is null and created_at > now() - interval '10 minutes' and link = '/whatsapp?chat=' || substr(num, 2)) then
      insert into public.notifications (user_id, kind, title, body, link) values (a.id, 'lead', case when made then 'New WhatsApp lead: ' else 'WhatsApp from ' end || coalesce(l.full_name, num), left(txt, 140), '/whatsapp?chat=' || substr(num, 2));
    end if;
  end loop;
  return case when made then 'lead_created' else 'saved' end;
end $$;

create function public.wa_threads() returns table (mobile text, lead_id uuid, name text, course text, owner_id uuid, last_body text, last_direction text, last_at timestamptz, waiting boolean, last_in timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.mobile, l.id, coalesce(l.full_name, c.mobile), l.course, l.owner_id, c.body, c.direction, c.created_at,
    exists (select 1 from public.wa_chats w where w.mobile = c.mobile and w.direction = 'in' and not w.done), (select max(w.created_at) from public.wa_chats w where w.mobile = c.mobile and w.direction = 'in')
  from (select distinct on (x.mobile) x.* from public.wa_chats x order by x.mobile, x.id desc) c left join public.leads l on l.mobile = c.mobile
  where app.is_active_user() and app.can_see_chat(c.mobile) order by 9 desc, c.created_at desc limit 300
$$;
create function public.wa_inbox_state() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', coalesce(((select value from public.app_settings where key = 'whatsapp_status')->>'connected')::boolean, false) or exists (select 1 from public.wa_chats),
    'connected', coalesce(((select value from public.app_settings where key = 'whatsapp_status')->>'connected')::boolean, false),
    'waiting', (select count(distinct w.mobile) from public.wa_chats w where w.direction = 'in' and not w.done and app.is_active_user() and app.can_see_chat(w.mobile)))
$$;
create function public.wa_done(p_mobile text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (app.is_active_user() and app.can_see_chat(p_mobile)) then raise exception 'You cannot open this chat.' using errcode = '42501'; end if;
  update public.wa_chats set done = true where mobile = p_mobile and direction = 'in' and not done;
end $$;
create function public.wa_reply(p_mobile text, p_text text) returns bigint language plpgsql security definer set search_path = '' as $$
declare t text := btrim(coalesce(p_text, '')); new_id bigint; lid uuid; url text := (select value->>'dispatch_url' from public.app_settings where key = 'whatsapp');
begin
  if not (app.is_active_user() and app.can_see_chat(p_mobile)) then raise exception 'You cannot open this chat.' using errcode = '42501'; end if;
  if t = '' or char_length(t) > 4000 then raise exception 'Write a message (up to 4,000 characters).' using errcode = 'P0001'; end if;
  if not ((public.wa_inbox_state())->>'connected')::boolean then raise exception 'WhatsApp is not connected yet. Ask Admin.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.wa_chats where mobile = p_mobile and direction = 'in' and created_at > now() - interval '24 hours') then
    raise exception 'More than 24 hours since their last message. WhatsApp does not allow a normal reply now. Please call, or write from the phone.' using errcode = 'P0001'; end if;
  if (select count(*) from public.wa_chats where sender_id = auth.uid() and created_at > now() - interval '1 minute') >= 20 then raise exception 'Too many messages. Wait a minute.' using errcode = 'P0001'; end if;
  insert into public.wa_chats (mobile, direction, body, sender_id, sender_name, status) values (p_mobile, 'out', t, auth.uid(), app.actor_name(), 'queued') returning id into new_id;
  update public.wa_chats set done = true where mobile = p_mobile and direction = 'in' and not done;
  select id into lid from public.leads where mobile = p_mobile;
  if lid is not null then
    perform app.log(lid, 'whatsapp', 'WhatsApp reply: ' || left(t, 200));
    update public.leads set last_contacted_at = now() where id = lid;
  end if;
  if url is not null then begin perform net.http_post(url := url, body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb); exception when others then raise warning 'wake skipped: %', sqlerrm; end; end if;
  return new_id;
end $$;

-- For the sender only (service role).
create function public.wa_chat_claim(p_limit int default 20) returns setof public.wa_chats language plpgsql security definer set search_path = '' as $$
begin
  update public.wa_chats set status = 'failed', error = 'Not confirmed by WhatsApp. Check before sending again.' where status = 'sending' and claimed_at < now() - interval '5 minutes';
  return query update public.wa_chats set status = 'sending', claimed_at = now(), tries = tries + 1 where id in (select id from public.wa_chats where status = 'queued' order by id limit least(p_limit, 20) for update skip locked) returning *;
end $$;
create function public.wa_chat_report(p_id bigint, p_ok boolean, p_provider_id text default null, p_error text default null) returns void language sql security definer set search_path = '' as $$
  update public.wa_chats set status = case when p_ok then 'sent' else 'failed' end, provider_id = coalesce(p_provider_id, provider_id), error = case when p_ok then null else left(p_error, 300) end where id = p_id and status = 'sending'
$$;
create function public.wa_chat_status(p_provider_id text, p_status text, p_error text default null) returns void language sql security definer set search_path = '' as $$
  update public.wa_chats set status = p_status, error = case when p_status = 'failed' then left(coalesce(p_error, 'WhatsApp could not deliver it.'), 300) end
  where provider_id = p_provider_id and direction = 'out' and p_status in ('delivered','read','failed') and not (status = 'read' and p_status = 'delivered')
$$;
do $$ declare f text; begin
  foreach f in array array['wa_incoming(jsonb)','wa_chat_claim(int)','wa_chat_report(bigint,boolean,text,text)','wa_chat_status(text,text,text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['wa_threads()','wa_inbox_state()','wa_done(text)','wa_reply(text,text)'] loop
    execute 'revoke execute on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
do $$ begin
  perform cron.schedule('naukrisala-wa-chat', '* * * * *', $c$select net.http_post(url := (select value->>'dispatch_url' from public.app_settings where key = 'whatsapp'), body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb) where exists (select 1 from public.wa_chats where status = 'queued' or (status = 'sending' and claimed_at < now() - interval '5 minutes')) and (select value->>'dispatch_url' from public.app_settings where key = 'whatsapp') is not null$c$);
exception when others then raise notice 'pg_cron not available here: %', sqlerrm; end $$;
