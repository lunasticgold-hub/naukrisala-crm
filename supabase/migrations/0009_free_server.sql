-- NaukriSala CRM: zero-cost self-hosted server (WhatsApp via Baileys, transcription, local AI), lead endpoint hardening,
-- recordings with retention, Google (Calendar + Gmail) connection. The free server talks to the database only through
-- the worker_* functions below, with a worker key that is stored hashed (no service key on the server).

---------------------------------------------------------------- history rows may go only together with their lead
create or replace function app.activity_lock() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and old.lead_id is not null and not exists (select 1 from public.leads where id = old.lead_id) then return old; end if;
  if tg_op = 'DELETE' and old.lead_id is null and old.task_id is not null and not exists (select 1 from public.tasks where id = old.task_id) then return old; end if;
  raise exception 'History cannot be edited or deleted.' using errcode = 'P0001';
end $$;
drop trigger history_locked on public.activities;
create trigger history_locked before update or delete on public.activities for each row execute function app.activity_lock();

---------------------------------------------------------------- website leads: idempotency, honeypot, rate limit
alter table public.leads add column client_ref text unique;
create table app.lead_hits (ip text not null, at timestamptz not null default now());
create index lead_hits_idx on app.lead_hits (ip, at desc);

drop function public.webhook_lead(text, jsonb);
create function public.webhook_lead(p_token text, p jsonb, p_ip text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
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
  insert into public.leads (full_name, mobile, whatsapp, email, city, course, source, source_url, priority, owner_id, stage, notes, client_ref)
  values (left(btrim(p->>'full_name'), 80), m, coalesce(app.mobile(p->>'whatsapp'), m), nullif(lower(left(btrim(p->>'email'), 200)), ''), nullif(left(btrim(p->>'city'), 80), ''), crs, src,
    left(nullif(p->>'source_url', ''), 500), 'hot', owner, case when owner is null then 'new' else 'assigned' end::public.lead_stage, left(nullif(btrim(p->>'notes'), ''), 2000), ref)
  returning id into new_id;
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
revoke execute on function public.webhook_lead(text, jsonb, text) from public;
grant execute on function public.webhook_lead(text, jsonb, text) to anon, authenticated;

-- Leads made in the app while offline carry a key, so a retry never creates a second lead.
create or replace function public.lead_by_ref(p_ref text) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.leads where client_ref = p_ref and app.can_see_lead(owner_id, id)
$$;
create or replace function app.lead_ref_set() returns trigger language plpgsql set search_path = '' as $$
begin new.client_ref := coalesce(new.client_ref, nullif(current_setting('crm.client_ref', true), '')); return new; end $$;
create trigger lead_ref_set before insert on public.leads for each row execute function app.lead_ref_set();
create function public.lead_create_once(p jsonb, p_ref text) returns uuid language plpgsql security definer set search_path = '' as $$
declare id uuid := public.lead_by_ref(p_ref);
begin
  if id is not null then return id; end if;
  perform set_config('crm.client_ref', left(p_ref, 80), true);
  return public.lead_create(p);
end $$;
revoke execute on function public.lead_by_ref(text), public.lead_create_once(jsonb, text) from public, anon;
grant execute on function public.lead_by_ref(text), public.lead_create_once(jsonb, text) to authenticated;

---------------------------------------------------------------- the free server
create table public.worker_state (
  id int primary key default 1 check (id = 1),
  heartbeat_at timestamptz, version text, base_url text,
  wa_status text not null default 'offline' check (wa_status in ('offline','qr','pairing','connecting','connected','logged_out','error')),
  wa_qr text, wa_pairing_code text, wa_number text, wa_error text, wa_connected_at timestamptz,
  wa_desired text not null default 'idle' check (wa_desired in ('idle','connect','disconnect','pair')), wa_pair_phone text,
  info jsonb not null default '{}', down_alerted_at timestamptz
);
insert into public.worker_state (id) values (1);
alter table public.worker_state enable row level security;
revoke all on public.worker_state from anon, authenticated;
grant select on public.worker_state to authenticated;
create policy "admin reads server state" on public.worker_state for select to authenticated using (app.is_admin());
create table app.worker_backup (id int primary key default 1, blob text not null, saved_at timestamptz not null default now());

create function app.worker_ok(p_token text) returns void language plpgsql stable security definer set search_path = '' as $$
declare h text := (select hash from app.secrets where key = 'worker_token');
begin
  if h is null or p_token is null or extensions.crypt(p_token, h) <> h then raise exception 'Wrong worker key.' using errcode = '42501'; end if;
end $$;

create function public.admin_new_worker_token() returns text language plpgsql security definer set search_path = '' as $$
declare tok text := 'nsw_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform app.require_admin();
  insert into app.secrets (key, hash) values ('worker_token', extensions.crypt(tok, extensions.gen_salt('bf', 8))) on conflict (key) do update set hash = excluded.hash;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'worker_key_created', 'setting', 'worker', 'Free server key');
  return tok;
end $$;

create function public.wa_request(p_action text, p_phone text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_action not in ('connect','disconnect','pair') then raise exception 'Unknown action.' using errcode = 'P0001'; end if;
  if p_action = 'pair' and app.mobile(p_phone) is null then raise exception 'Enter the 10-digit number of the WhatsApp that will send alerts.' using errcode = 'P0001', hint = 'phone'; end if;
  update public.worker_state set wa_desired = p_action, wa_pair_phone = case when p_action = 'pair' then app.mobile(p_phone) end, wa_error = null where id = 1;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'whatsapp_' || p_action, 'setting', 'whatsapp', 'WhatsApp');
end $$;

-- Worker check-in every 30 s: reports health, receives what Admin asked for.
create function public.worker_heartbeat(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.worker_state;
begin
  perform app.worker_ok(p_token);
  update public.worker_state set heartbeat_at = now(), version = p->>'version', base_url = coalesce(nullif(p->>'base_url', ''), base_url), info = coalesce(p->'info', info), down_alerted_at = null where id = 1;
  select * into s from public.worker_state where id = 1;
  return jsonb_build_object('wa_desired', s.wa_desired, 'wa_pair_phone', s.wa_pair_phone,
    'settings', (select value from public.app_settings where key = 'note_taker') - 'removed_series',
    'whatsapp', (select value - 'templates' from public.app_settings where key = 'whatsapp'));
end $$;
create function public.worker_wa_state(p_token text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare was text := (select wa_status from public.worker_state where id = 1);
begin
  perform app.worker_ok(p_token);
  update public.worker_state set wa_status = coalesce(p->>'status', wa_status), wa_qr = p->>'qr', wa_pairing_code = p->>'pairing_code',
    wa_number = case when p ? 'number' then p->>'number' else wa_number end, wa_error = p->>'error',
    wa_connected_at = case when p->>'status' = 'connected' and was <> 'connected' then now() else wa_connected_at end,
    wa_desired = case when p->>'status' in ('connected','logged_out') or (p->>'status' = 'offline' and wa_desired = 'disconnect') then 'idle' else wa_desired end
  where id = 1;
  if p->>'status' = 'connected' and was <> 'connected' then
    update public.app_settings set value = jsonb_set(value, '{provider}', '"self_hosted"') where key = 'whatsapp';
    insert into public.app_settings (key, value) values ('whatsapp_status', jsonb_build_object('connected', true, 'number', p->>'number', 'name', 'Linked WhatsApp (free)', 'checked_at', now()))
      on conflict (key) do update set value = excluded.value;
  elsif p->>'status' in ('logged_out','offline') and was = 'connected' then
    update public.app_settings set value = jsonb_build_object('connected', false, 'reason', p->>'status', 'checked_at', now()) where key = 'whatsapp_status';
  end if;
end $$;
create function public.worker_backup_save(p_token text, p_blob text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.worker_ok(p_token);
  if length(p_blob) > 5000000 then raise exception 'Backup too large.' using errcode = 'P0001'; end if;
  insert into app.worker_backup (id, blob) values (1, p_blob) on conflict (id) do update set blob = excluded.blob, saved_at = now();
end $$;
create function public.worker_backup_get(p_token text) returns text language plpgsql stable security definer set search_path = '' as $$
begin perform app.worker_ok(p_token); return (select blob from app.worker_backup where id = 1); end $$;

-- One WhatsApp queue, two senders: the free server (default) or the official API edge function.
alter function public.wa_claim(int) rename to wa_claim_any;
revoke execute on function public.wa_claim_any(int) from public, anon, authenticated, service_role;
create function public.wa_claim(p_limit int default 20) returns setof public.whatsapp_messages language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select value->>'provider' from public.app_settings where key = 'whatsapp'), 'self_hosted') <> 'cloud_api' then return; end if;
  return query select * from public.wa_claim_any(p_limit);
end $$;
create function public.worker_wa_claim(p_token text, p_limit int default 10) returns setof public.whatsapp_messages language plpgsql security definer set search_path = '' as $$
begin
  perform app.worker_ok(p_token);
  if coalesce((select value->>'provider' from public.app_settings where key = 'whatsapp'), 'self_hosted') <> 'self_hosted' then return; end if;
  if (select wa_status from public.worker_state where id = 1) <> 'connected' then return; end if;
  return query select * from public.wa_claim_any(p_limit);
end $$;
create function public.worker_wa_report(p_token text, p_id bigint, p_ok boolean, p_provider_id text default null, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin perform app.worker_ok(p_token); perform public.wa_report(p_id, p_ok, p_provider_id, p_error); end $$;
create function public.worker_wa_status(p_token text, p_provider_id text, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.worker_ok(p_token); perform public.wa_status_update(p_provider_id, p_status); end $$;
update public.app_settings set value = value || '{"provider":"self_hosted","daily_cap":100}'::jsonb where key = 'whatsapp';

-- Manual fallback: Admin sends a queued message himself from wa.me, then marks it done.
create function public.wa_mark_manual(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  update public.whatsapp_messages set status = 'sent', sent_at = now(), error = 'Sent by hand (wa.me)' where id = p_id and status in ('queued','retry','failed','skipped','sending');
end $$;
-- Anyone may see the Admin's WhatsApp number, to send their own daily update by hand when the server is down.
create function public.admin_whatsapp() returns text language sql stable security definer set search_path = '' as $$
  select whatsapp_number from public.users where role = 'admin' and is_active and whatsapp_number is not null and app.is_active_user() order by created_at limit 1
$$;

---------------------------------------------------------------- recordings, transcription jobs, retention
alter table public.meetings drop constraint meetings_platform_check;
alter table public.meetings add constraint meetings_platform_check check (platform in ('google_meet','zoom','teams','jitsi','in_person','upload','other'));
alter table public.meetings add column calendar_event_id text unique;
update public.app_settings set value = value || '{"jitsi_url":null,"delete_transcripts":false,"whisper_model":"large-v3-turbo","llm_model":"qwen2.5:7b-instruct","llm_fallback":"off"}'::jsonb where key = 'note_taker';

create table public.meeting_jobs (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings on delete cascade,
  source text not null check (source in ('recorder','upload_audio','jitsi','transcript')),
  file_name text, size_bytes bigint, duration_s int,
  status text not null default 'waiting_upload' check (status in ('waiting_upload','queued','processing','done','failed','deleted')),
  stage text, progress int not null default 0, attempts int not null default 0, error text,
  upload_key text, audio_path text, audio_bytes bigint, partial boolean not null default false,
  created_by uuid references public.users, created_at timestamptz not null default now(), started_at timestamptz, finished_at timestamptz, deleted_at timestamptz
);
create index meeting_jobs_status_idx on public.meeting_jobs (status, created_at);
alter table public.meeting_jobs enable row level security;
revoke all on public.meeting_jobs from anon, authenticated;
grant select (id, meeting_id, source, file_name, size_bytes, duration_s, status, stage, progress, attempts, error, audio_bytes, partial, created_at, started_at, finished_at, deleted_at) on public.meeting_jobs to authenticated;
create policy "see jobs of my meetings" on public.meeting_jobs for select to authenticated using (app.can_see_meeting(meeting_id));
create table app.play_tickets (key_hash text primary key, job_id uuid not null, expires_at timestamptz not null);

-- Start a recording or upload. Returns the one-time key the browser sends to the free server with the file.
create function public.meeting_job_create(p_meeting uuid, p_source text, p_file text default null, p_size bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.meetings; k text := encode(extensions.gen_random_bytes(24), 'hex'); j uuid;
begin
  select * into m from public.meetings where id = p_meeting;
  if m.id is null or not app.can_see_meeting(p_meeting) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  if not (app.is_admin() or m.organiser_id = auth.uid() or app.can_manage_meeting(p_meeting, 'edit')) then raise exception 'Only the Admin or the meeting organiser can record or upload.' using errcode = '42501'; end if;
  if m.bot_status = 'removed' and p_source = 'recorder' then raise exception 'The note taker was removed from this meeting. Add it back first.' using errcode = 'P0001'; end if;
  if p_source = 'transcript' then -- transcript already saved on the meeting: only the AI notes step runs
    insert into public.meeting_jobs (meeting_id, source, file_name, status, stage, created_by) values (p_meeting, 'transcript', left(p_file, 200), 'queued', 'Waiting for the free server', auth.uid()) returning id into j;
    update public.meetings set status = 'processing', updated_at = now() where id = p_meeting;
    perform app.meeting_audit('transcript_uploaded', p_meeting);
    return jsonb_build_object('job', j);
  end if;
  if (select heartbeat_at from public.worker_state where id = 1) is null then raise exception 'The free server is not set up yet, so recordings cannot be transcribed. Upload the meeting’s transcript file instead.' using errcode = 'P0001'; end if;
  insert into public.meeting_jobs (meeting_id, source, file_name, size_bytes, upload_key, created_by) values (p_meeting, p_source, left(p_file, 200), p_size, encode(extensions.digest(k, 'sha256'), 'hex'), auth.uid()) returning id into j;
  update public.meetings set bot_status = case when p_source = 'recorder' then 'recording' else bot_status end, status = case when p_source = 'recorder' then 'recording' else status end, updated_at = now() where id = p_meeting;
  perform app.meeting_audit(case when p_source = 'recorder' then 'recording_started' else 'recording_uploaded' end, p_meeting, jsonb_build_object('source', p_source));
  return jsonb_build_object('job', j, 'key', k, 'upload_url', (select base_url from public.worker_state where id = 1));
end $$;
-- Browser stopped recording (or upload failed before reaching the server).
create function public.meeting_job_cancel(p_job uuid) returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs;
begin
  select * into j from public.meeting_jobs where id = p_job;
  if j.id is null or not (app.is_admin() or j.created_by = auth.uid()) then raise exception 'Not found.' using errcode = 'P0001'; end if;
  update public.meeting_jobs set status = 'failed', error = 'Cancelled before upload' where id = p_job and status = 'waiting_upload';
  update public.meetings set bot_status = case when bot_status = 'recording' then 'left' else bot_status end, status = case when status = 'recording' then 'scheduled' else status end where id = j.meeting_id;
end $$;
create function public.meeting_play_ticket(p_meeting uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; k text := encode(extensions.gen_random_bytes(18), 'hex');
begin
  if not app.can_see_meeting(p_meeting) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  select * into j from public.meeting_jobs where meeting_id = p_meeting and audio_path is not null and deleted_at is null order by created_at desc limit 1;
  if j.id is null then return null; end if;
  delete from app.play_tickets where expires_at < now();
  insert into app.play_tickets values (encode(extensions.digest(k, 'sha256'), 'hex'), j.id, now() + interval '30 minutes');
  return jsonb_build_object('url', (select base_url from public.worker_state where id = 1) || '/audio/' || j.id || '?k=' || k);
end $$;

-- Worker side of jobs.
create function public.worker_job_upload_ok(p_token text, p_job uuid, p_key text, p_bytes bigint, p_partial boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs;
begin
  perform app.worker_ok(p_token);
  if exists (select 1 from public.meeting_jobs x join public.meetings m on m.id = x.meeting_id where x.id = p_job and m.discarded_at is not null and m.discarded_at > x.created_at) then
    update public.meeting_jobs set status = 'failed', error = 'Recording discarded by Admin' where id = p_job; return jsonb_build_object('ok', false, 'discarded', true);
  end if;
  select * into j from public.meeting_jobs where id = p_job and status = 'waiting_upload' and upload_key = encode(extensions.digest(p_key, 'sha256'), 'hex') and created_at > now() - interval '12 hours';
  if j.id is null then return jsonb_build_object('ok', false); end if;
  update public.meeting_jobs set status = 'queued', size_bytes = p_bytes, upload_key = null, partial = p_partial, stage = 'Waiting in queue' where id = p_job;
  update public.meetings set status = 'processing', bot_status = case when bot_status = 'recording' then 'left' else bot_status end, partial_at = case when p_partial then coalesce(partial_at, now()) else partial_at end, updated_at = now() where id = j.meeting_id;
  return jsonb_build_object('ok', true, 'meeting', j.meeting_id);
end $$;
create function public.worker_check_play(p_token text, p_job uuid, p_key text) returns text language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.worker_ok(p_token);
  return (select j.audio_path from app.play_tickets t join public.meeting_jobs j on j.id = t.job_id
    where t.key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex') and t.job_id = p_job and t.expires_at > now() and j.deleted_at is null);
end $$;
create function public.worker_job_claim(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; m public.meetings; s jsonb := (select value from public.app_settings where key = 'note_taker');
begin
  perform app.worker_ok(p_token);
  update public.meeting_jobs set status = 'queued', stage = 'Restarted after server restart' where status = 'processing' and started_at < now() - interval '3 hours' and attempts < 3;
  select * into j from public.meeting_jobs where status = 'queued' order by created_at limit 1 for update skip locked;
  if j.id is null then return null; end if;
  update public.meeting_jobs set status = 'processing', attempts = attempts + 1, started_at = now(), stage = 'Starting', progress = 1 where id = j.id;
  select * into m from public.meetings where id = j.meeting_id;
  return jsonb_build_object('job', j.id, 'meeting', m.id, 'title', m.title, 'partial', j.partial, 'source', j.source,
    'transcript', case when j.source = 'transcript' then (select transcript from public.meeting_notes where meeting_id = m.id) end,
    'vocabulary', s->'vocabulary', 'whisper_model', s->>'whisper_model', 'llm_model', s->>'llm_model', 'llm_fallback', s->>'llm_fallback',
    'attendees', (select coalesce(jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', a.display_name)), '[]') from public.meeting_attendees a where a.meeting_id = m.id),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.full_name)), '[]') from public.users u where u.is_active and u.removed_at is null and not u.is_sample),
    'today', app.today_ist());
end $$;
create function public.worker_job_progress(p_token text, p_job uuid, p_progress int, p_stage text, p_duration int default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.worker_ok(p_token);
  update public.meeting_jobs set progress = greatest(0, least(99, p_progress)), stage = left(p_stage, 120), duration_s = coalesce(p_duration, duration_s) where id = p_job and status = 'processing';
end $$;
create function public.worker_job_fail(p_token text, p_job uuid, p_error text) returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; a record;
begin
  perform app.worker_ok(p_token);
  select * into j from public.meeting_jobs where id = p_job;
  if j.attempts < 3 then update public.meeting_jobs set status = 'queued', error = left(p_error, 500), stage = 'Will retry' where id = p_job;
  else
    update public.meeting_jobs set status = 'failed', error = left(p_error, 500), finished_at = now() where id = p_job;
    update public.meetings set status = 'failed' where id = j.meeting_id;
    for a in select id from public.users where role = 'admin' and is_active loop
      perform app.notify(a.id, 'meeting_ready', 'Transcription failed: ' || (select title from public.meetings where id = j.meeting_id), left(p_error, 200), '/meetings/' || j.meeting_id);
    end loop;
  end if;
end $$;
-- Results: transcript + AI notes + proposed tasks. Tasks always land in Pending Admin Review.
create function public.worker_job_result(p_token text, p_job uuid, p_transcript jsonb, p_notes jsonb, p_tasks jsonb, p_audio_path text, p_audio_bytes bigint, p_duration int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; m public.meetings; n public.meeting_notes; t jsonb; owner uuid; admin_id uuid; made int := 0; flagged int := 0; full_text text; a record;
begin
  perform app.worker_ok(p_token);
  select * into j from public.meeting_jobs where id = p_job and status = 'processing';
  if j.id is null then return jsonb_build_object('ok', false); end if;
  select * into m from public.meetings where id = j.meeting_id;
  select * into n from public.meeting_notes where meeting_id = m.id;
  select id into admin_id from public.users where role = 'admin' and is_active order by created_at limit 1;
  full_text := lower((select string_agg(x->>'text', ' ') from jsonb_array_elements(coalesce(p_transcript, '[]')) x));
  update public.meeting_notes set transcript = coalesce(p_transcript, '[]'), ai_version = p_notes,
    summary = case when edited_at is null or summary is null then nullif(p_notes->>'summary', '') else summary end,
    decisions = case when edited_at is null or decisions = '[]' then coalesce(p_notes->'decisions', '[]') else decisions end,
    discussion = case when edited_at is null or discussion = '[]' then coalesce(p_notes->'discussion', '[]') else discussion end,
    open_questions = case when edited_at is null or open_questions = '[]' then coalesce(p_notes->'open_questions', '[]') else open_questions end
  where meeting_id = m.id;
  for t in select * from jsonb_array_elements(coalesce(p_tasks, '[]')) limit 40 loop
    -- No invented tasks: the quote must really be in the transcript.
    if nullif(btrim(t->>'title'), '') is null or nullif(btrim(t->>'quote'), '') is null or position(lower(left(btrim(t->>'quote'), 60)) in coalesce(full_text, '')) = 0 then continue; end if;
    owner := (select id from public.users where id = nullif(t->>'owner_id', '')::uuid and is_active and removed_at is null);
    insert into public.tasks (title, description, type, assignee_id, assigner_id, priority, due_at, approval_status, source_type, source_meeting_id, source_quote, source_ts, needs_confirmation)
    values (left(btrim(t->>'title'), 200), case when owner is null then 'Owner not clear from the meeting: ' || coalesce(t->>'owner_name', 'not stated') end, 'Other', coalesce(owner, admin_id), null, 'normal',
      case when t->>'deadline' ~ '^\d{4}-\d{2}-\d{2}' then ((t->>'deadline') || case when t->>'deadline' ~ 'T' then '' else 'T18:00:00+05:30' end)::timestamptz end,
      'pending', 'meeting', m.id, left(btrim(t->>'quote'), 500), nullif(t->>'ts', '')::numeric::int,
      owner is null or not (t->>'deadline' ~ '^\d{4}-\d{2}-\d{2}'));
    made := made + 1;
    if owner is null or not (t->>'deadline' ~ '^\d{4}-\d{2}-\d{2}') then flagged := flagged + 1; end if;
  end loop;
  update public.meeting_jobs set status = 'done', progress = 100, stage = 'Done', finished_at = now(), audio_path = p_audio_path, audio_bytes = p_audio_bytes, duration_s = coalesce(p_duration, duration_s), error = null where id = p_job;
  update public.meetings set status = 'ready', recording_url = case when p_audio_path is not null then 'worker:' || p_job end,
    ends_at = coalesce(ends_at, starts_at + make_interval(secs => coalesce(p_duration, 0))), updated_at = now() where id = m.id;
  perform app.meeting_audit('meeting_notes_ready', m.id, jsonb_build_object('tasks', made, 'needs_confirmation', flagged, 'segments', jsonb_array_length(coalesce(p_transcript, '[]'))));
  for a in select id from public.users where role = 'admin' and is_active loop
    perform app.notify(a.id, 'meeting_ready', '📝 Notes ready: ' || m.title, made || ' proposed tasks waiting for your review' || case when flagged > 0 then ' (' || flagged || ' need your confirmation)' else '' end, '/meetings/' || m.id);
  end loop;
  return jsonb_build_object('ok', true, 'tasks', made);
end $$;

-- Daily retention: recordings older than the setting are deleted on the free server, and logged here.
create function public.worker_retention_due(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d int := coalesce(((select value from public.app_settings where key = 'note_taker')->>'retention_days')::int, 180);
begin
  perform app.worker_ok(p_token);
  return (select coalesce(jsonb_agg(jsonb_build_object('job', id, 'path', audio_path)), '[]') from public.meeting_jobs where audio_path is not null and deleted_at is null and finished_at < now() - make_interval(days => d));
end $$;
create function public.worker_recording_deleted(p_token text, p_job uuid, p_reason text default 'retention') returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; v_full boolean := coalesce(((select value from public.app_settings where key = 'note_taker')->>'delete_transcripts')::boolean, false);
begin
  perform app.worker_ok(p_token);
  update public.meeting_jobs set deleted_at = now(), status = 'deleted' where id = p_job and deleted_at is null returning * into j;
  if j.id is null then return; end if;
  update public.meetings set recording_url = null, discarded_at = now() where id = j.meeting_id;
  if v_full and p_reason = 'retention' then update public.meeting_notes set transcript = '[]' where meeting_id = j.meeting_id; end if;
  insert into public.audit_log (actor_name, action, entity_type, entity_id, entity_name, changes)
  values ('Free server', case when p_reason = 'retention' then 'recording_auto_deleted' else 'recording_deleted' end, 'meeting', j.meeting_id::text,
    (select title from public.meetings where id = j.meeting_id), jsonb_build_object('bytes', j.audio_bytes, 'transcript_deleted', v_full and p_reason = 'retention'));
end $$;
-- Admin deletes a recording now (or the whole meeting): the free server removes the files on its next check-in.
create table app.worker_file_deletes (job_id uuid primary key, path text not null, created_at timestamptz not null default now());
create or replace function public.meeting_delete(p_id uuid, p_what text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  insert into app.worker_file_deletes (job_id, path) select id, audio_path from public.meeting_jobs where meeting_id = p_id and audio_path is not null and deleted_at is null on conflict do nothing;
  update public.meeting_jobs set deleted_at = now(), status = 'deleted' where meeting_id = p_id and audio_path is not null and deleted_at is null;
  if p_what = 'recording' then
    update public.meetings set recording_url = null, discarded_at = now() where id = p_id;
    perform app.meeting_audit('recording_deleted', p_id);
  else
    perform app.meeting_audit('meeting_deleted', p_id);
    delete from public.meetings where id = p_id;
  end if;
end $$;
create function public.worker_commands(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  perform app.worker_ok(p_token);
  select coalesce(jsonb_agg(jsonb_build_object('job', job_id, 'path', path)), '[]') into r from app.worker_file_deletes;
  delete from app.worker_file_deletes;
  return r;
end $$;

-- Free server down for more than 15 minutes: tell the Admin once.
create or replace function app.worker_watch() returns void language plpgsql security definer set search_path = '' as $$
declare s public.worker_state; a record;
begin
  select * into s from public.worker_state where id = 1;
  if s.heartbeat_at is not null and s.heartbeat_at < now() - interval '15 minutes' and s.down_alerted_at is null then
    for a in select id from public.users where role = 'admin' and is_active loop
      insert into public.notifications (user_id, kind, title, body, link) values (a.id, 'escalation', 'Free server is offline', 'Last check-in ' || to_char(s.heartbeat_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || '. WhatsApp alerts wait in the queue; use the tap-to-send links meanwhile.', '/settings/server');
    end loop;
    update public.worker_state set down_alerted_at = now(), wa_status = 'offline' where id = 1;
  end if;
end $$;
do $$ begin perform cron.schedule('naukrisala-worker-watch', '*/5 * * * *', 'select app.worker_watch()');
exception when others then raise notice 'pg_cron not available here: %', sqlerrm; end $$;

---------------------------------------------------------------- Google (Calendar read + Gmail send), token encrypted by the CRM server
create table app.google_account (id int primary key default 1 check (id = 1), email text not null, scopes text not null, enc_refresh text not null, connected_at timestamptz not null default now(), connected_by uuid);
create function public.google_save(p_email text, p_scopes text, p_enc text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  insert into app.google_account (id, email, scopes, enc_refresh, connected_by) values (1, lower(p_email), p_scopes, p_enc, auth.uid())
  on conflict (id) do update set email = excluded.email, scopes = excluded.scopes, enc_refresh = excluded.enc_refresh, connected_at = now(), connected_by = auth.uid();
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'google_connected', 'setting', 'google', lower(p_email));
end $$;
create function public.google_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin perform app.require_admin(); return (select jsonb_build_object('email', email, 'scopes', scopes, 'enc', enc_refresh, 'connected_at', connected_at) from app.google_account where id = 1); end $$;
create function public.google_status() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.is_admin() then (select jsonb_build_object('email', email, 'connected_at', connected_at, 'scopes', scopes) from app.google_account where id = 1) end
$$;
create function public.google_disconnect() returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin(); delete from app.google_account where id = 1;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'google_disconnected', 'setting', 'google', 'Google');
end $$;
create function public.meeting_from_calendar(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare id uuid := (select meetings.id from public.meetings where calendar_event_id = p->>'event_id'); e text;
begin
  perform app.require_admin();
  if id is not null then return id; end if;
  id := public.meeting_create(p);
  update public.meetings set calendar_event_id = p->>'event_id' where meetings.id = id;
  for e in select lower(x) from jsonb_array_elements_text(coalesce(p->'team_emails', '[]')) x loop
    insert into public.meeting_attendees (meeting_id, user_id, display_name, email) select id, u.id, u.full_name, u.email from public.users u
      where lower(u.email) = e and u.is_active and u.id <> auth.uid() and not exists (select 1 from public.meeting_attendees a where a.meeting_id = id and a.user_id = u.id);
  end loop;
  return id;
end $$;

-- The note taker is "on" for a meeting once the free server has checked in at least once.
create or replace function app.bot_start_status(p_external boolean, p_series text) returns text language sql stable security definer set search_path = '' as $$
  select case when (select heartbeat_at from public.worker_state where id = 1) is null then 'not_connected'
              when (s.value->>'paused')::boolean then 'skipped'
              when p_series is not null and s.value->'removed_series' ? p_series then 'removed'
              when p_external and coalesce((s.value->>'external_off')::boolean, true) then 'skipped'
              else 'will_join' end
  from public.app_settings s where s.key = 'note_taker'
$$;
-- Jitsi room links for internal meetings (address reported by the free server, or set by Admin).
create function public.jitsi_room() returns text language sql volatile security definer set search_path = '' as $$
  select case when app.is_active_user() and base is not null then rtrim(base, '/') || '/NaukriSala-' || encode(extensions.gen_random_bytes(6), 'hex') end
  from (select coalesce((select nullif(value->>'jitsi_url', '') from public.app_settings where key = 'note_taker'), (select info->>'jitsi_url' from public.worker_state where id = 1)) as base) x
$$;
create function public.server_public() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.is_active_user() then jsonb_build_object('online', heartbeat_at > now() - interval '3 minutes', 'seen', heartbeat_at, 'upload_url', base_url,
    'jitsi', coalesce((select nullif(value->>'jitsi_url', '') from public.app_settings where key = 'note_taker'), info->>'jitsi_url'), 'busy', info->>'busy',
    'queue', (select count(*) from public.meeting_jobs where status in ('queued','processing'))) end
  from public.worker_state where id = 1
$$;
create function public.server_configured() returns boolean language sql stable security definer set search_path = '' as
$$ select app.is_admin() and exists (select 1 from app.secrets where key = 'worker_token') $$;
revoke execute on function public.server_configured() from public, anon;
grant execute on function public.server_configured() to authenticated;
revoke execute on function public.jitsi_room(), public.server_public() from public, anon;
grant execute on function public.jitsi_room(), public.server_public() to authenticated;

---------------------------------------------------------------- grants
revoke execute on all functions in schema app from public;
grant execute on function app.is_active_user(), app.is_admin(), app.can_see_user(uuid), app.can_see_lead(uuid, uuid), app.my_role(), app.can_see_task(uuid),
  app.can_see_meeting(uuid), app.can_manage_meeting(uuid, text) to authenticated;
revoke execute on function public.admin_new_worker_token(), public.wa_request(text, text), public.wa_mark_manual(bigint), public.admin_whatsapp(),
  public.meeting_job_create(uuid, text, text, bigint), public.meeting_job_cancel(uuid), public.meeting_play_ticket(uuid),
  public.google_save(text, text, text), public.google_get(), public.google_status(), public.google_disconnect(), public.meeting_from_calendar(jsonb), public.wa_claim(int) from public, anon;
grant execute on function public.admin_new_worker_token(), public.wa_request(text, text), public.wa_mark_manual(bigint), public.admin_whatsapp(),
  public.meeting_job_create(uuid, text, text, bigint), public.meeting_job_cancel(uuid), public.meeting_play_ticket(uuid),
  public.google_save(text, text, text), public.google_get(), public.google_status(), public.google_disconnect(), public.meeting_from_calendar(jsonb) to authenticated;
revoke execute on function public.wa_claim(int) from authenticated;
-- The free server calls these with the public API key plus its own worker key.
revoke execute on function public.worker_heartbeat(text, jsonb), public.worker_wa_state(text, jsonb), public.worker_backup_save(text, text), public.worker_backup_get(text),
  public.worker_wa_claim(text, int), public.worker_wa_report(text, bigint, boolean, text, text), public.worker_wa_status(text, text, text),
  public.worker_job_upload_ok(text, uuid, text, bigint, boolean), public.worker_check_play(text, uuid, text), public.worker_job_claim(text), public.worker_job_progress(text, uuid, int, text, int),
  public.worker_job_fail(text, uuid, text), public.worker_job_result(text, uuid, jsonb, jsonb, jsonb, text, bigint, int), public.worker_retention_due(text),
  public.worker_recording_deleted(text, uuid, text), public.worker_commands(text) from public;
grant execute on function public.worker_heartbeat(text, jsonb), public.worker_wa_state(text, jsonb), public.worker_backup_save(text, text), public.worker_backup_get(text),
  public.worker_wa_claim(text, int), public.worker_wa_report(text, bigint, boolean, text, text), public.worker_wa_status(text, text, text),
  public.worker_job_upload_ok(text, uuid, text, bigint, boolean), public.worker_check_play(text, uuid, text), public.worker_job_claim(text), public.worker_job_progress(text, uuid, int, text, int),
  public.worker_job_fail(text, uuid, text), public.worker_job_result(text, uuid, jsonb, jsonb, jsonb, text, bigint, int), public.worker_retention_due(text),
  public.worker_recording_deleted(text, uuid, text), public.worker_commands(text) to anon;
do $$ begin grant execute on function public.wa_claim(int) to service_role; exception when undefined_object then null; end $$;
