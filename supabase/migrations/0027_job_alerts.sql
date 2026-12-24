-- Job Alerts: one shared daily queue for the WhatsApp job alerts of naukrisala.in, sent by tapping.
-- Signups and send history stay in the WEBSITE's database (ns_job_alerts, ns_job_alert_sends). Only the CRM server talks to it.
-- Every function here needs the person's permission AND a proof that the CRM server is calling, so nobody can skip the history write from a browser.

alter table public.users add column can_send_job_alerts boolean not null default false;
update public.users set can_send_job_alerts = true where role = 'admin'; -- the others are switched on by the Admin

create table public.job_alert_queue (
  id uuid primary key default gen_random_uuid(), digest_date date not null, alert_id bigint not null,
  subscriber_name text not null, whatsapp text not null check (whatsapp ~ '^[6-9][0-9]{9}$'), track text not null,
  jobs jsonb not null check (jsonb_typeof(jobs) = 'array' and jsonb_array_length(jobs) between 1 and 5), message text not null,
  status text not null default 'pending' check (status in ('pending','claimed','sent','skipped','failed')), -- 'failed' is for the later official WhatsApp API
  claimed_by uuid references public.users, claimed_at timestamptz,
  opened_by uuid references public.users, opened_at timestamptz, -- who last opened WhatsApp for it, kept after the claim ends
  confirming_at timestamptz,                                     -- "Mark sent" is being written to the history right now
  sent_by uuid references public.users, sent_at timestamptz,
  skipped_by uuid references public.users, skipped_at timestamptz, skip_reason text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (digest_date, whatsapp, track));
create table public.job_alert_runs (
  id bigint generated always as identity primary key, digest_date date not null, by_id uuid references public.users, by_name text not null,
  added int not null, already int not null, no_jobs int not null, subscribers int not null, test boolean not null, at timestamptz not null default now());
create index on public.job_alert_runs (digest_date, at desc);
-- live_from: the day the old daily digest is switched off. Until then only test_alert_id (the Admin's own signup) gets into the queue.
create table public.job_alert_settings (id int primary key default 1 check (id = 1), live_from date, test_alert_id bigint, updated_at timestamptz not null default now());
insert into public.job_alert_settings default values;
alter table public.job_alert_queue enable row level security; alter table public.job_alert_runs enable row level security; alter table public.job_alert_settings enable row level security;
revoke all on public.job_alert_queue, public.job_alert_runs, public.job_alert_settings from public, anon, authenticated; -- phone numbers: only through the functions below

---------------------------------------------------------------- who may
create function app.ja_flag() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users where id = auth.uid() and is_active and removed_at is null and can_send_job_alerts) $$;
create function app.ja_proof(p text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.secrets where key = 'job_alerts_server' and hash = encode(extensions.digest(coalesce(p, ''), 'sha256'), 'hex')) $$;
create function app.ja_check(p_proof text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.ja_flag() then raise exception 'You do not have access to Job Alerts.' using errcode = '42501'; end if;
  if not app.ja_proof(p_proof) then raise exception 'Job Alerts is not set up yet. The Admin has to open it once.' using errcode = 'P0001', hint = 'setup'; end if;
end $$;
create function app.ja_today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function app.ja_audit(p_action text, p_id text, p_name text, p_changes jsonb default '{}') returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes) values (auth.uid(), app.actor_name(), p_action, 'job_alert', p_id, p_name, p_changes) $$; -- never a phone number
-- Claims end after 15 minutes. Runs before every read and every claim.
create function app.ja_expire() returns void language sql security definer set search_path = '' as $$
  update public.job_alert_queue set status = 'pending', claimed_by = null, claimed_at = null, confirming_at = null, updated_at = now()
  where status = 'claimed' and claimed_at < now() - interval '15 minutes' and coalesce(confirming_at, '-infinity') < now() - interval '1 minute' $$;

-- The CRM server registers its proof when the Admin opens Job Alerts. Only the hash is kept.
create function public.job_alerts_link(p_proof text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin(); if char_length(coalesce(p_proof, '')) < 32 then return; end if;
  insert into app.secrets (key, hash) values ('job_alerts_server', encode(extensions.digest(p_proof, 'sha256'), 'hex')) on conflict (key) do update set hash = excluded.hash where app.secrets.hash <> excluded.hash;
end $$;
create function public.job_alerts_allow(p_user uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare u public.users; begin
  perform app.require_admin(); select * into u from public.users where id = p_user and removed_at is null for update;
  if u.id is null then raise exception 'Person not found.' using errcode = 'P0001'; end if;
  if u.can_send_job_alerts is not distinct from p_on then return; end if;
  update public.users set can_send_job_alerts = coalesce(p_on, false), updated_at = now() where id = p_user;
  if not p_on then update public.job_alert_queue set status = 'pending', claimed_by = null, claimed_at = null, updated_at = now() where status = 'claimed' and claimed_by = p_user; end if;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes)
    values (auth.uid(), app.actor_name(), 'job_alerts_access', 'user', p_user::text, u.full_name, jsonb_build_object('can_send_job_alerts', jsonb_build_object('from', u.can_send_job_alerts, 'to', p_on)));
end $$;
-- Menu badge and dashboard card. Null = no access. No names or numbers.
create function public.job_alerts_me() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.ja_flag() then (select jsonb_build_object('todo', p, 'sent', s, 'total', t, 'made', exists (select 1 from public.job_alert_runs where digest_date = app.ja_today()),
      'live', coalesce((select live_from <= app.ja_today() from public.job_alert_settings), false))
    from (select count(*) filter (where status = 'pending' or (status = 'claimed' and claimed_at < now() - interval '15 minutes')) p, count(*) filter (where status = 'sent') s, count(*) t from public.job_alert_queue where digest_date = app.ja_today()) x) end $$;

---------------------------------------------------------------- making the queue
-- Adds only what is missing. Existing rows of any status are never touched. Most 50 people a day.
create function app.ja_add(p_rows jsonb, p_none jsonb, p_subscribers int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare d date := app.ja_today(); s public.job_alert_settings; have int; made int; missing int; none int; live boolean; begin
  perform pg_advisory_xact_lock(727401); -- two people tapping Generate together
  select * into s from public.job_alert_settings; live := coalesce(s.live_from <= d, false);
  if not live and exists (select 1 from jsonb_array_elements(p_rows) x where (x->>'alert_id')::bigint is distinct from s.test_alert_id) then
    raise exception 'Only the test signup can be used before the cutover date.' using errcode = 'P0001', hint = 'cutover'; end if;
  select count(*) into have from public.job_alert_queue where digest_date = d;
  select count(*) into missing from jsonb_array_elements(p_rows) x where not exists (select 1 from public.job_alert_queue q where q.digest_date = d and q.whatsapp = x->>'whatsapp' and q.track = x->>'track');
  select count(*) into none from jsonb_array_elements(coalesce(p_none, '[]')) x where not exists (select 1 from public.job_alert_queue q where q.digest_date = d and q.whatsapp = x->>'whatsapp' and q.track = x->>'track');
  with new_rows as (select x, o from jsonb_array_elements(p_rows) with ordinality e(x, o)
      where not exists (select 1 from public.job_alert_queue q where q.digest_date = d and q.whatsapp = x->>'whatsapp' and q.track = x->>'track') order by o limit greatest(0, 50 - have)),
    ins as (insert into public.job_alert_queue (digest_date, alert_id, subscriber_name, whatsapp, track, jobs, message, created_at)
      select d, (x->>'alert_id')::bigint, x->>'name', x->>'whatsapp', x->>'track', x->'jobs', x->>'message', now() + o * interval '1 millisecond' from new_rows on conflict (digest_date, whatsapp, track) do nothing returning 1)
  select count(*) into made from ins;
  insert into public.job_alert_runs (digest_date, by_id, by_name, added, already, no_jobs, subscribers, test) values (d, auth.uid(), case when auth.uid() is null then 'Automatic' else app.actor_name() end, made, have, none, p_subscribers, not live);
  perform app.ja_audit('job_alerts_generated', d::text, made || ' added', jsonb_build_object('added', made, 'already', have, 'no_new_jobs', none, 'test', not live));
  return jsonb_build_object('added', made, 'already', have, 'no_jobs', none, 'over_limit', missing - made, 'live', live);
end $$;
create function public.job_alerts_add(p_proof text, p_rows jsonb, p_none jsonb, p_subscribers int) returns jsonb language plpgsql security definer set search_path = '' as $$
begin perform app.ja_check(p_proof); return app.ja_add(p_rows, p_none, p_subscribers); end $$;
-- The morning run has no login: the proof alone counts. It does nothing before the cutover date.
create function public.job_alerts_cron(p_proof text, p_rows jsonb, p_none jsonb, p_subscribers int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; u record; begin
  if auth.uid() is not null or not app.ja_proof(p_proof) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if not coalesce((select live_from <= app.ja_today() from public.job_alert_settings), false) then return jsonb_build_object('added', 0, 'live', false); end if;
  if p_rows is null then return jsonb_build_object('live', true); end if;
  r := app.ja_add(p_rows, p_none, p_subscribers);
  if (r->>'added')::int > 0 then for u in select id from public.users where can_send_job_alerts and is_active and removed_at is null loop
    perform app.notify(u.id, 'job_alerts', 'Job alerts are ready: ' || (r->>'added') || ' to send', 'Open Job Alerts and send them on WhatsApp.', '/job-alerts', false); end loop; end if;
  return r;
end $$;

---------------------------------------------------------------- the queue
create function public.job_alerts_today(p_proof text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.ja_check(p_proof); perform app.ja_expire();
  return jsonb_build_object('day', app.ja_today(), 'settings', (select jsonb_build_object('live_from', live_from, 'test_alert_id', test_alert_id, 'live', coalesce(live_from <= app.ja_today(), false)) from public.job_alert_settings),
    'run', (select to_jsonb(r) - 'by_id' from public.job_alert_runs r where digest_date = app.ja_today() order by at desc limit 1),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.subscriber_name, 'track', q.track, 'jobs', q.jobs, 'message', q.message, 'status', q.status,
        'claimed_by', app.uname(q.claimed_by), 'claimed_at', q.claimed_at, 'mine', coalesce(q.claimed_by = auth.uid(), false), 'whatsapp', case when q.claimed_by = auth.uid() then q.whatsapp end,
        'opened_by', app.uname(q.opened_by), 'opened_at', q.opened_at, 'opened_mine', coalesce(q.opened_by = auth.uid(), false),
        'sent_by', app.uname(q.sent_by), 'sent_at', q.sent_at, 'skipped_by', app.uname(q.skipped_by), 'skipped_at', q.skipped_at, 'skip_reason', q.skip_reason) order by q.created_at, q.alert_id)
      from public.job_alert_queue q where digest_date = app.ja_today()), '[]'));
end $$;
-- One atomic update. If it changes nothing, someone else was first.
create function public.job_alerts_claim(p_proof text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.job_alert_queue; begin
  perform app.ja_check(p_proof);
  update public.job_alert_queue set status = 'claimed', claimed_by = auth.uid(), claimed_at = now(), opened_by = auth.uid(), opened_at = now(), confirming_at = null, updated_at = now()
    where id = p_id and digest_date = app.ja_today() and (status = 'pending' or (status = 'claimed' and claimed_at < now() - interval '15 minutes' and coalesce(confirming_at, '-infinity') < now() - interval '1 minute')) returning * into q;
  if q.id is not null then perform app.ja_audit('job_alert_claimed', q.id::text, q.subscriber_name); return jsonb_build_object('whatsapp', q.whatsapp, 'message', q.message); end if;
  select * into q from public.job_alert_queue where id = p_id;
  if q.id is null then raise exception 'Not found. Reload the page.' using errcode = 'P0001'; end if;
  if q.status = 'claimed' and q.claimed_by = auth.uid() then return jsonb_build_object('whatsapp', q.whatsapp, 'message', q.message); end if; -- second tap
  raise exception '%', case q.status when 'claimed' then split_part(app.uname(q.claimed_by), ' ', 1) || ' is sending this one.' when 'sent' then 'Already sent by ' || split_part(app.uname(q.sent_by), ' ', 1) || '.' when 'skipped' then 'This one was skipped.' else 'This is from another day.' end using errcode = 'P0001', hint = 'taken';
end $$;
create function public.job_alerts_release(p_proof text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.job_alert_queue; begin
  perform app.ja_check(p_proof); select * into q from public.job_alert_queue where id = p_id for update;
  if q.id is null or q.status in ('sent','skipped') then raise exception 'This one is already closed. Reload the page.' using errcode = 'P0001', hint = 'taken'; end if;
  if q.status = 'pending' then if q.opened_by = auth.uid() then update public.job_alert_queue set opened_by = null, opened_at = null, updated_at = now() where id = p_id; end if; return; end if;
  if q.claimed_by <> auth.uid() and not app.is_admin() then raise exception '% is sending this one.', split_part(app.uname(q.claimed_by), ' ', 1) using errcode = 'P0001', hint = 'taken'; end if;
  if q.confirming_at > now() - interval '1 minute' then raise exception 'It is being saved as sent. Try again in a minute.' using errcode = 'P0001'; end if;
  update public.job_alert_queue set status = 'pending', claimed_by = null, claimed_at = null, opened_by = null, opened_at = null, confirming_at = null, updated_at = now() where id = p_id;
  perform app.ja_audit('job_alert_released', q.id::text, q.subscriber_name);
end $$;
-- "Mark sent", step 1: is it mine? Then the server writes the website history. Step 2 (job_alerts_sent) closes it. If the history fails, it stays claimed.
-- Someone who opened WhatsApp but confirms after 15 minutes may still do so, as long as nobody else took it: the message did go out.
create function public.job_alerts_confirm(p_proof text, p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare q public.job_alert_queue; begin
  perform app.ja_check(p_proof); select * into q from public.job_alert_queue where id = p_id for update;
  if q.id is null then raise exception 'Not found. Reload the page.' using errcode = 'P0001'; end if;
  if q.status = 'sent' and q.sent_by = auth.uid() then return jsonb_build_object('done', true); end if; -- second tap
  if not coalesce((q.status = 'claimed' and q.claimed_by = auth.uid()) or (q.status = 'pending' and q.digest_date = app.ja_today() and q.opened_by = auth.uid()), false) then
    raise exception '%', case q.status when 'claimed' then split_part(app.uname(q.claimed_by), ' ', 1) || ' is sending this one.' when 'sent' then 'Already sent by ' || split_part(app.uname(q.sent_by), ' ', 1) || '.' when 'skipped' then 'This one was skipped.' else 'Tap Send on WhatsApp first.' end using errcode = 'P0001', hint = 'taken'; end if;
  update public.job_alert_queue set status = 'claimed', claimed_by = auth.uid(), claimed_at = coalesce(claimed_at, now()), confirming_at = now(), updated_at = now() where id = p_id;
  return jsonb_build_object('done', false, 'alert_id', q.alert_id, 'job_ids', (select jsonb_agg(j->>'id') from jsonb_array_elements(q.jobs) j));
end $$;
create function public.job_alerts_sent(p_proof text, p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare q public.job_alert_queue; begin
  perform app.ja_check(p_proof); select * into q from public.job_alert_queue where id = p_id for update;
  if q.status = 'sent' then return; end if;
  if q.id is null or q.status <> 'claimed' or q.claimed_by <> auth.uid() or q.confirming_at is null then raise exception 'Could not save. Reload the page.' using errcode = 'P0001'; end if;
  update public.job_alert_queue set status = 'sent', sent_by = auth.uid(), sent_at = now(), confirming_at = null, updated_at = now() where id = p_id;
  perform app.ja_audit('job_alert_sent', q.id::text, q.subscriber_name, jsonb_build_object('jobs', jsonb_array_length(q.jobs)));
end $$;
create function public.job_alerts_skip(p_proof text, p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare q public.job_alert_queue; begin
  perform app.ja_check(p_proof); perform app.ja_expire(); select * into q from public.job_alert_queue where id = p_id for update;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Write a short reason.' using errcode = 'P0001', hint = 'reason'; end if;
  if q.id is null or q.digest_date <> app.ja_today() or not (q.status = 'pending' or (q.status = 'claimed' and q.claimed_by = auth.uid())) then raise exception 'Someone else changed this one. Reload the page.' using errcode = 'P0001', hint = 'taken'; end if;
  update public.job_alert_queue set status = 'skipped', skipped_by = auth.uid(), skipped_at = now(), skip_reason = left(btrim(p_reason), 200), claimed_by = null, claimed_at = null, confirming_at = null, updated_at = now() where id = p_id;
  perform app.ja_audit('job_alert_skipped', q.id::text, q.subscriber_name, jsonb_build_object('reason', left(btrim(p_reason), 200)));
end $$;
-- After the server changed the website's rows. Opting out also takes the person's open items out of today's queue; reactivating puts back those it removed.
create function public.job_alerts_opted(p_proof text, p_whatsapp text, p_track text, p_name text, p_alert bigint, p_out boolean) returns int language plpgsql security definer set search_path = '' as $$
declare n int := 0; begin
  perform app.ja_check(p_proof); perform app.ja_expire();
  if p_out then update public.job_alert_queue set status = 'skipped', skipped_by = auth.uid(), skipped_at = now(), skip_reason = 'Opted out', claimed_by = null, claimed_at = null, updated_at = now()
      where whatsapp = p_whatsapp and track = p_track and digest_date = app.ja_today() and (status = 'pending' or (status = 'claimed' and claimed_by = auth.uid() and confirming_at is null));
  else update public.job_alert_queue set status = 'pending', skipped_by = null, skipped_at = null, skip_reason = null, opened_by = null, opened_at = null, updated_at = now()
      where whatsapp = p_whatsapp and track = p_track and digest_date = app.ja_today() and status = 'skipped' and skip_reason = 'Opted out'; end if;
  get diagnostics n = row_count;
  perform app.ja_audit(case when p_out then 'job_alert_opted_out' else 'job_alert_reactivated' end, p_alert::text, p_name, jsonb_build_object('track', p_track, 'queue_items', n));
  return n;
end $$;
create function public.job_alerts_history(p_proof text, p_day date) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.ja_check(p_proof); perform app.ja_expire();
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.subscriber_name, 'track', q.track, 'count', jsonb_array_length(q.jobs), 'message', q.message, 'status', q.status, 'by', app.uname(coalesce(q.sent_by, q.skipped_by)), 'at', coalesce(q.sent_at, q.skipped_at), 'reason', q.skip_reason) order by q.created_at)
    from public.job_alert_queue q where digest_date = p_day), '[]');
end $$;
create function public.job_alerts_settings_save(p_proof text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare s public.job_alert_settings; begin
  perform app.ja_check(p_proof); perform app.require_admin(); select * into s from public.job_alert_settings for update;
  update public.job_alert_settings set live_from = case when p ? 'live_from' then nullif(p->>'live_from', '')::date else live_from end, test_alert_id = case when p ? 'test_alert_id' then nullif(p->>'test_alert_id', '')::bigint else test_alert_id end, updated_at = now();
  perform app.ja_audit(case when p ? 'live_from' then 'job_alerts_cutover' else 'job_alerts_test' end, 'settings', coalesce(p->>'live_from', 'test signup'));
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig, n.nspname ns, p.proname pn from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'public' and p.proname like 'job\_alerts\_%') or (n.nspname = 'app' and p.proname like 'ja\_%') loop
    execute 'revoke execute on function ' || f.sig || ' from public, anon, authenticated';
    if f.ns = 'public' then execute 'grant execute on function ' || f.sig || ' to ' || case when f.pn = 'job_alerts_cron' then 'anon' else 'authenticated' end; end if;
  end loop; end $$;
