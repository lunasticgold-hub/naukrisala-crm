-- Note taker without a server: the browser records or cuts audio into parts, parts wait in a private bucket, and the CRM
-- (on Vercel) sends them to Groq's free speech-to-text and AI. A one-minute tick continues long jobs when a free limit is full.
-- Order of a job: waiting_upload → queued → processing (audio parts, then notes) → done | failed.

alter table public.meeting_jobs add column parts_n int not null default 0, add column part_at timestamptz, add column next_run_at timestamptz, add column lease_until timestamptz;
grant select (parts_n, part_at, next_run_at) on public.meeting_jobs to authenticated;

create table app.meeting_parts (
  job_id uuid not null references public.meeting_jobs on delete cascade, n int not null,
  path text not null unique, bytes bigint not null, start_s numeric not null, seconds numeric not null,
  url text, segments jsonb, created_at timestamptz not null default now(), primary key (job_id, n)
);
create table app.note_parts (job_id uuid not null references public.meeting_jobs on delete cascade, i int not null, note jsonb not null, primary key (job_id, i));
create table app.recording_deletes (path text primary key, created_at timestamptz not null default now());
create table app.notes_tick_keys (key text primary key, created_at timestamptz not null default now());

-- A part that leaves the table (deleted meeting, discarded recording, retention) always takes its audio file with it.
create function app.part_gone() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into app.recording_deletes (path) values (old.path) on conflict do nothing; return null; end $$;
create trigger part_gone after delete on app.meeting_parts for each row execute function app.part_gone();

create function app.notes_on() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from app.secrets where key = 'ai_server') $$;
create function public.notes_ready() returns boolean language sql stable security definer set search_path = '' as
$$ select app.is_active_user() and app.notes_on() $$;

create or replace function app.bot_start_status(p_external boolean, p_series text) returns text language sql stable security definer set search_path = '' as $$
  select case when not app.notes_on() then 'not_connected'
              when (s.value->>'paused')::boolean then 'skipped'
              when p_series is not null and s.value->'removed_series' ? p_series then 'removed'
              when p_external and coalesce((s.value->>'external_off')::boolean, true) then 'skipped'
              else 'will_join' end
  from public.app_settings s where s.key = 'note_taker'
$$;

---------------------------------------------------------------- the person recording or uploading
create or replace function public.meeting_job_create(p_meeting uuid, p_source text, p_file text default null, p_size bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.meetings; j uuid;
begin
  select * into m from public.meetings where id = p_meeting;
  if m.id is null or not app.can_see_meeting(p_meeting) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  if not (app.is_admin() or m.organiser_id = auth.uid() or app.can_manage_meeting(p_meeting, 'edit')) then raise exception 'Only the Admin or the meeting organiser can record or upload.' using errcode = '42501'; end if;
  if p_source not in ('recorder', 'upload_audio', 'transcript') then raise exception 'Unknown source.' using errcode = 'P0001'; end if;
  if m.bot_status = 'removed' and p_source = 'recorder' then raise exception 'The note taker was removed from this meeting. Add it back first.' using errcode = 'P0001'; end if;
  if not app.notes_on() then raise exception 'The free AI is not connected yet. The Admin connects it in Settings → Brain AI. You can still add notes by hand.' using errcode = 'P0001'; end if;
  if p_source = 'transcript' then -- the transcript is already saved on the meeting: only the notes step runs
    insert into public.meeting_jobs (meeting_id, source, file_name, status, stage, next_run_at, created_by) values (p_meeting, 'transcript', left(p_file, 200), 'queued', 'Starting soon', now(), auth.uid()) returning id into j;
    update public.meetings set status = 'processing', updated_at = now() where id = p_meeting;
    perform app.meeting_audit('transcript_uploaded', p_meeting);
    return jsonb_build_object('job', j);
  end if;
  insert into public.meeting_jobs (meeting_id, source, file_name, size_bytes, created_by) values (p_meeting, p_source, left(p_file, 200), p_size, auth.uid()) returning id into j;
  update public.meetings set bot_status = case when p_source = 'recorder' then 'recording' else bot_status end, status = case when p_source = 'recorder' then 'recording' else status end, updated_at = now() where id = p_meeting;
  perform app.meeting_audit(case when p_source = 'recorder' then 'recording_started' else 'recording_uploaded' end, p_meeting, jsonb_build_object('source', p_source));
  return jsonb_build_object('job', j);
end $$;

-- Storage rules ask these. The first folder of a file is the job id.
create function app.can_add_part(p_folder text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and exists (select 1 from public.meeting_jobs where id::text = p_folder and status = 'waiting_upload' and created_by = auth.uid())
$$;
create function app.can_hear_part(p_folder text) returns boolean language sql stable security definer set search_path = '' as $$
  select app.is_active_user() and exists (select 1 from public.meeting_jobs where id::text = p_folder and deleted_at is null and app.can_see_meeting(meeting_id))
$$;

create function public.meeting_part_add(p_job uuid, p_n int, p_path text, p_bytes bigint, p_start numeric, p_seconds numeric, p_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs;
begin
  select * into j from public.meeting_jobs where id = p_job and created_by = auth.uid() for update;
  if j.id is null or not app.is_active_user() then raise exception 'Not found.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.meetings where id = j.meeting_id and discarded_at > j.created_at) then return jsonb_build_object('discarded', true); end if;
  if j.status <> 'waiting_upload' then raise exception 'This recording is already closed.' using errcode = 'P0001'; end if;
  if p_n not between 0 and 47 or p_path !~ ('^' || p_job || '/\d{1,2}\.(webm|ogg|mp4|m4a|mp3|wav)$') or p_bytes not between 1 and 26214400 or p_seconds <= 0 or p_seconds > 1700 or p_start < 0 then
    raise exception 'This part of the recording is not valid.' using errcode = 'P0001'; end if;
  insert into app.meeting_parts (job_id, n, path, bytes, start_s, seconds, url) values (p_job, p_n, p_path, p_bytes, p_start, p_seconds, p_url)
    on conflict (job_id, n) do update set url = excluded.url;
  update public.meeting_jobs set parts_n = x.n, size_bytes = x.b, duration_s = x.s, part_at = now()
    from (select count(*)::int n, sum(bytes) b, sum(seconds)::int s from app.meeting_parts where job_id = p_job) x where id = p_job;
  return jsonb_build_object('ok', true);
end $$;
-- All parts are in. p_parts = null: use what was saved before the browser closed.
create function public.meeting_job_ready(p_job uuid, p_parts int default null, p_partial boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs;
begin
  select * into j from public.meeting_jobs where id = p_job for update;
  if j.id is null or not (app.is_admin() or (app.is_active_user() and j.created_by = auth.uid())) then raise exception 'Not found.' using errcode = 'P0001'; end if;
  if j.status <> 'waiting_upload' then return; end if;
  if exists (select 1 from public.meetings where id = j.meeting_id and discarded_at > j.created_at) then
    delete from app.meeting_parts where job_id = p_job; update public.meeting_jobs set status = 'failed', error = 'Recording discarded by Admin' where id = p_job; return; end if;
  if j.parts_n = 0 or (p_parts is not null and j.parts_n <> p_parts) then raise exception 'Some of the recording has not been saved yet. Try again.' using errcode = 'P0001'; end if;
  update public.meeting_jobs set status = 'queued', stage = 'Starting soon', next_run_at = now(), partial = p_partial where id = p_job;
  update public.meetings set status = 'processing', bot_status = case when bot_status = 'recording' then 'left' else bot_status end, partial_at = case when p_partial then coalesce(partial_at, now()) else partial_at end, updated_at = now() where id = j.meeting_id;
end $$;
create or replace function public.meeting_job_cancel(p_job uuid) returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs;
begin
  select * into j from public.meeting_jobs where id = p_job for update;
  if j.id is null or not (app.is_admin() or (app.is_active_user() and j.created_by = auth.uid())) then raise exception 'Not found.' using errcode = 'P0001'; end if;
  if j.status = 'waiting_upload' then
    delete from app.meeting_parts where job_id = p_job;
    update public.meeting_jobs set status = 'failed', error = 'Recording thrown away.', parts_n = 0 where id = p_job;
  end if;
  update public.meetings set bot_status = case when bot_status = 'recording' then 'left' else bot_status end, status = case when status = 'recording' then 'scheduled' else status end where id = j.meeting_id;
end $$;
create function public.meeting_job_retry(p_job uuid) returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs;
begin
  select * into j from public.meeting_jobs where id = p_job for update;
  if j.id is null or not (app.is_admin() or (app.is_active_user() and j.created_by = auth.uid())) then raise exception 'Not found.' using errcode = 'P0001'; end if;
  if j.status <> 'failed' or not (j.source = 'transcript' or exists (select 1 from app.meeting_parts where job_id = p_job)) then raise exception 'Nothing is left to try again. Upload the recording or transcript.' using errcode = 'P0001'; end if;
  update public.meeting_jobs set status = 'queued', stage = 'Starting soon', attempts = 0, error = null, finished_at = null, next_run_at = now(), lease_until = null where id = p_job;
  update public.meetings set status = 'processing', updated_at = now() where id = j.meeting_id;
end $$;
create function public.meeting_recording_parts(p_meeting uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_see_meeting(p_meeting) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  return (select coalesce(jsonb_agg(p.path order by p.n), '[]') from app.meeting_parts p
    where p.job_id = (select id from public.meeting_jobs where meeting_id = p_meeting and status = 'done' and deleted_at is null and parts_n > 0 order by created_at desc limit 1));
end $$;

---------------------------------------------------------------- the CRM server (p_secret is derived from the AI key; only its hash is stored)
create function app.notes_guard(p_secret text) returns void language plpgsql stable security definer set search_path = '' as
$$ begin if not app.ai_ok(p_secret) then raise exception 'Not allowed.' using errcode = '42501'; end if; end $$;
create function public.notes_tick_ok(p_key text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from app.notes_tick_keys where key = p_key and created_at > now() - interval '5 minutes') $$;

create function public.notes_claim(p_secret text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; m public.meetings; p app.meeting_parts; r jsonb;
begin
  perform app.notes_guard(p_secret);
  select * into j from public.meeting_jobs where status in ('queued', 'processing') and next_run_at <= now() and (lease_until is null or lease_until < now()) order by created_at limit 1 for update skip locked;
  if j.id is null then return null; end if;
  update public.meeting_jobs set status = 'processing', started_at = coalesce(started_at, now()), lease_until = now() + interval '4 minutes', progress = greatest(progress, 3),
    stage = case when stage like 'Waiting%' or stage = 'Starting soon' then 'Working' else stage end where id = j.id;
  select * into m from public.meetings where id = j.meeting_id;
  r := jsonb_build_object('job', j.id, 'title', m.title, 'today', app.today_ist(), 'vocabulary', (select value->'vocabulary' from public.app_settings where key = 'note_taker'),
    'team', (select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.full_name)), '[]') from public.users u where u.is_active and u.removed_at is null and not u.is_sample));
  if j.source <> 'transcript' then
    select * into p from app.meeting_parts where job_id = j.id and segments is null order by n limit 1;
    if p.job_id is not null then
      return r || jsonb_build_object('step', 'audio', 'n', p.n, 'url', p.url, 'path', p.path, 'start', p.start_s, 'seconds', p.seconds);
    end if;
  end if;
  return r || jsonb_build_object('step', 'notes', 'duration', j.duration_s,
    'segments', case when j.source = 'transcript' then (select transcript from public.meeting_notes where meeting_id = m.id)
      else (select coalesce(jsonb_agg(s order by p2.n, o), '[]') from app.meeting_parts p2, jsonb_array_elements(p2.segments) with ordinality as x(s, o) where p2.job_id = j.id) end,
    'done', (select coalesce(jsonb_agg(note order by i), '[]') from app.note_parts where job_id = j.id));
end $$;
create function public.notes_part_done(p_secret text, p_job uuid, p_n int, p_segments jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare t int; d int;
begin
  perform app.notes_guard(p_secret);
  update app.meeting_parts set segments = coalesce(p_segments, '[]'), url = null where job_id = p_job and n = p_n;
  select count(*), count(segments) into t, d from app.meeting_parts where job_id = p_job;
  update public.meeting_jobs set attempts = 0, lease_until = null, next_run_at = now(), error = null, progress = 5 + (75 * d / greatest(t, 1)),
    stage = case when d < t then 'Writing down what was said: part ' || (d + 1) || ' of ' || t else 'Writing the notes' end where id = p_job and status = 'processing';
end $$;
create function public.notes_note_done(p_secret text, p_job uuid, p_i int, p_total int, p_note jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.notes_guard(p_secret);
  insert into app.note_parts values (p_job, p_i, p_note) on conflict do nothing;
  update public.meeting_jobs set attempts = 0, lease_until = null, next_run_at = now(), error = null, progress = 80 + (18 * (p_i + 1) / (p_total + 1)), stage = 'Writing the notes' where id = p_job and status = 'processing';
end $$;
create function public.notes_wait(p_secret text, p_job uuid, p_seconds int) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.notes_guard(p_secret);
  update public.meeting_jobs set lease_until = null, stage = 'Waiting for the free limit to reset', next_run_at = now() + make_interval(secs => least(greatest(p_seconds, 5), 21600)) where id = p_job and status = 'processing';
end $$;
create function public.notes_fail(p_secret text, p_job uuid, p_error text, p_final boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs;
begin
  perform app.notes_guard(p_secret);
  select * into j from public.meeting_jobs where id = p_job and status = 'processing' for update;
  if j.id is null then return; end if;
  if not p_final and j.attempts < 3 then
    update public.meeting_jobs set attempts = attempts + 1, error = left(p_error, 300), stage = 'Trying again soon', lease_until = null, next_run_at = now() + make_interval(mins => j.attempts + 1) where id = p_job; return;
  end if;
  update public.meeting_jobs set status = 'failed', error = left(p_error, 300), finished_at = now(), lease_until = null where id = p_job;
  update public.meetings set status = 'failed' where id = j.meeting_id;
  insert into public.notifications (user_id, kind, title, body, link)
    select u.id, 'meeting_ready', 'Notes could not be made: ' || (select title from public.meetings where id = j.meeting_id), left(p_error, 200), '/meetings/' || j.meeting_id
    from public.users u where u.is_active and (u.role = 'admin' or u.id = j.created_by);
end $$;
-- Results: transcript, notes, proposed tasks. Every task waits in Pending Admin Review.
create function public.notes_result(p_secret text, p_job uuid, p_transcript jsonb, p_notes jsonb, p_tasks jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; m public.meetings; t jsonb; v_owner uuid; admin_id uuid; made int := 0; flagged int := 0; full_text text; ok_date boolean; a record;
begin
  perform app.notes_guard(p_secret);
  select * into j from public.meeting_jobs where id = p_job and status = 'processing' for update;
  if j.id is null then return jsonb_build_object('ok', false); end if;
  select * into m from public.meetings where id = j.meeting_id;
  select id into admin_id from public.users where role = 'admin' and is_active order by created_at limit 1;
  full_text := lower((select string_agg(x->>'text', ' ') from jsonb_array_elements(coalesce(p_transcript, '[]')) x));
  insert into public.meeting_notes (meeting_id) values (m.id) on conflict do nothing;
  update public.meeting_notes set transcript = coalesce(p_transcript, '[]'), ai_version = p_notes,
    summary = case when edited_at is null or summary is null then nullif(p_notes->>'summary', '') else summary end,
    decisions = case when edited_at is null or decisions = '[]' then coalesce(p_notes->'decisions', '[]') else decisions end,
    discussion = case when edited_at is null or discussion = '[]' then coalesce(p_notes->'discussion', '[]') else discussion end,
    open_questions = case when edited_at is null or open_questions = '[]' then coalesce(p_notes->'open_questions', '[]') else open_questions end
  where meeting_id = m.id;
  for t in select * from jsonb_array_elements(coalesce(p_tasks, '[]')) limit 40 loop
    -- No invented tasks: the quote must really be in the transcript.
    if nullif(btrim(t->>'title'), '') is null or nullif(btrim(t->>'quote'), '') is null or position(lower(left(btrim(t->>'quote'), 60)) in coalesce(full_text, '')) = 0 then continue; end if;
    v_owner := (select id from public.users where id = nullif(t->>'owner_id', '')::uuid and is_active and removed_at is null);
    ok_date := coalesce(t->>'deadline' ~ '^\d{4}-\d{2}-\d{2}$' and pg_input_is_valid(t->>'deadline', 'date'), false);
    insert into public.tasks (title, description, type, assignee_id, assigner_id, priority, due_at, approval_status, source_type, source_meeting_id, source_quote, source_ts, needs_confirmation)
    values (left(btrim(t->>'title'), 200), case when v_owner is null then 'Owner not clear from the meeting: ' || coalesce(t->>'owner_name', 'not stated') end, 'Other', coalesce(v_owner, admin_id), null, 'normal',
      case when ok_date then ((t->>'deadline') || 'T18:00:00+05:30')::timestamptz end,
      'pending', 'meeting', m.id, left(btrim(t->>'quote'), 500), nullif(t->>'ts', '')::numeric::int, v_owner is null or not ok_date);
    made := made + 1;
    if v_owner is null or not ok_date then flagged := flagged + 1; end if;
  end loop;
  update public.meeting_jobs set status = 'done', progress = 100, stage = 'Done', finished_at = now(), lease_until = null, error = null, audio_bytes = size_bytes where id = p_job;
  delete from app.note_parts where job_id = p_job;
  update app.meeting_parts set segments = '[]', url = null where job_id = p_job; -- the text now lives on the meeting; only the audio path is kept
  update public.meetings set status = 'ready', recording_url = case when j.parts_n > 0 then 'crm:' || p_job else recording_url end,
    ends_at = coalesce(ends_at, starts_at + make_interval(secs => coalesce(j.duration_s, 0))), updated_at = now() where id = m.id;
  perform app.meeting_audit('meeting_notes_ready', m.id, jsonb_build_object('tasks', made, 'needs_confirmation', flagged, 'segments', jsonb_array_length(coalesce(p_transcript, '[]'))));
  for a in select id from public.users where role = 'admin' and is_active loop
    perform app.notify(a.id, 'meeting_ready', '📝 Notes ready: ' || m.title, made || ' proposed tasks waiting for your review' || case when flagged > 0 then ' (' || flagged || ' need your confirmation)' else '' end, '/meetings/' || m.id);
  end loop;
  return jsonb_build_object('ok', true, 'tasks', made);
end $$;

---------------------------------------------------------------- deleting audio
create or replace function public.meeting_delete(p_id uuid, p_what text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  delete from app.meeting_parts where job_id in (select id from public.meeting_jobs where meeting_id = p_id);
  update public.meeting_jobs set deleted_at = now(), status = 'deleted' where meeting_id = p_id and source <> 'transcript' and deleted_at is null;
  if p_what = 'recording' then
    update public.meetings set recording_url = null, discarded_at = now(), status = case when status = 'processing' then 'scheduled' else status end where id = p_id;
    perform app.meeting_audit('recording_deleted', p_id);
  else
    perform app.meeting_audit('meeting_deleted', p_id);
    delete from public.meetings where id = p_id;
  end if;
end $$;
create function app.recording_drop(p_job uuid, p_why text) returns void language plpgsql security definer set search_path = '' as $$
declare j public.meeting_jobs; b bigint; v_full boolean := coalesce(((select value from public.app_settings where key = 'note_taker')->>'delete_transcripts')::boolean, false);
begin
  select * into j from public.meeting_jobs where id = p_job;
  select sum(bytes) into b from app.meeting_parts where job_id = p_job;
  delete from app.meeting_parts where job_id = p_job;
  update public.meeting_jobs set deleted_at = now(), status = case when status = 'done' then 'deleted' else status end where id = p_job;
  update public.meetings set recording_url = null where id = j.meeting_id and recording_url = 'crm:' || p_job;
  if v_full and p_why = 'retention' then update public.meeting_notes set transcript = '[]' where meeting_id = j.meeting_id; end if;
  insert into public.audit_log (actor_name, action, entity_type, entity_id, entity_name, changes)
  values ('CRM', 'recording_auto_deleted', 'meeting', j.meeting_id::text, (select title from public.meetings where id = j.meeting_id), jsonb_build_object('bytes', b, 'why', p_why, 'transcript_deleted', v_full and p_why = 'retention'));
end $$;
-- Hourly: old recordings, unfinished ones, and the oldest first when the free storage (1 GB, shared with task files) fills up.
create function app.recordings_sweep(p_cap bigint default 734003200) returns void language plpgsql security definer set search_path = '' as $$
declare r record; d int := greatest(coalesce(((select value from public.app_settings where key = 'note_taker')->>'retention_days')::int, 180), 7);
begin
  for r in select id from public.meeting_jobs j where exists (select 1 from app.meeting_parts where job_id = j.id)
      and ((status in ('done', 'failed') and coalesce(finished_at, created_at) < now() - make_interval(days => d)) or (status = 'failed' and coalesce(finished_at, created_at) < now() - interval '14 days')) loop
    perform app.recording_drop(r.id, 'retention');
  end loop;
  for r in select id, meeting_id from public.meeting_jobs where status = 'waiting_upload' and coalesce(part_at, created_at) < now() - interval '3 days' loop
    delete from app.meeting_parts where job_id = r.id;
    update public.meeting_jobs set status = 'failed', error = 'The recording was never finished.', parts_n = 0 where id = r.id;
    update public.meetings set bot_status = case when bot_status = 'recording' then 'left' else bot_status end, status = case when status = 'recording' then 'scheduled' else status end where id = r.meeting_id;
  end loop;
  loop
    exit when coalesce((select sum(bytes) from app.meeting_parts), 0) <= p_cap;
    select id into r from public.meeting_jobs j where status = 'done' and exists (select 1 from app.meeting_parts where job_id = j.id) order by finished_at limit 1;
    exit when r.id is null;
    perform app.recording_drop(r.id, 'storage_full');
  end loop;
  begin -- files whose part was never registered
    insert into app.recording_deletes (path) select o.name from storage.objects o where o.bucket_id = 'recordings' and o.created_at < now() - interval '3 days' and not exists (select 1 from app.meeting_parts p where p.path = o.name) on conflict do nothing;
  exception when others then raise notice 'storage check skipped: %', sqlerrm; end;
end $$;
-- For the cleaner function only (service role).
create function public.recording_deletes_next() returns setof text language sql stable security definer set search_path = '' as $$ select path from app.recording_deletes order by created_at limit 100 $$;
create function public.recording_deletes_done(p_paths text[]) returns void language sql security definer set search_path = '' as $$ delete from app.recording_deletes where path = any(p_paths) $$;
create function public.recordings_stored() returns bigint language plpgsql stable security definer set search_path = '' as $$
begin perform app.require_admin(); return (select coalesce(sum(bytes), 0) from app.meeting_parts); end $$;

---------------------------------------------------------------- schedules
create function app.notes_tick() returns void language plpgsql security definer set search_path = '' as $$
declare k text; v_site text := coalesce((select value->>'url' from public.app_settings where key = 'site'), 'https://naukrisala-crm.vercel.app'); r record;
begin
  if exists (select 1 from public.meeting_jobs where status in ('queued', 'processing') and next_run_at <= now() and (lease_until is null or lease_until < now())) then
    delete from app.notes_tick_keys where created_at < now() - interval '5 minutes';
    k := encode(extensions.gen_random_bytes(24), 'hex');
    insert into app.notes_tick_keys (key) values (k);
    perform net.http_post(url := v_site || '/api/notes/run', body := '{}'::jsonb, headers := jsonb_build_object('content-type', 'application/json', 'x-notes-key', k));
  end if;
  -- Nobody picked the job up for 20 minutes: the AI key was changed or removed. Say so once instead of waiting silently.
  for r in update public.meeting_jobs j set stage = 'Waiting: the AI key needs a check', error = 'The AI key needs a check: Settings → Brain AI → Test key.'
      where status in ('queued', 'processing') and next_run_at < now() - interval '20 minutes' and (lease_until is null or lease_until < now() - interval '20 minutes') and stage <> 'Waiting: the AI key needs a check' returning j.meeting_id loop
    insert into public.notifications (user_id, kind, title, body, link) select id, 'escalation', 'Meeting notes are waiting', 'The AI key needs a check. Open Settings → Brain AI and test the key.', '/settings/brain-ai' from public.users where role = 'admin' and is_active;
  end loop;
end $$;
create function app.recordings_clean() returns void language plpgsql security definer set search_path = '' as $$
declare v_url text := replace((select value->>'dispatch_url' from public.app_settings where key = 'whatsapp'), 'wa-dispatch', 'recordings-clean');
begin
  perform app.recordings_sweep();
  if v_url like '%recordings-clean' and exists (select 1 from app.recording_deletes) then
    perform net.http_post(url := v_url, body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb);
  end if;
end $$;
do $$ begin
  perform cron.schedule('naukrisala-notes-tick', '* * * * *', 'select app.notes_tick()');
  perform cron.schedule('naukrisala-recordings-clean', '17 * * * *', 'select app.recordings_clean()');
  perform cron.unschedule('naukrisala-worker-watch'); -- the separate free server is not used any more
exception when others then raise notice 'pg_cron not available here: %', sqlerrm; end $$;

---------------------------------------------------------------- rights
do $$ declare f text; begin
  foreach f in array array['app.part_gone()','app.notes_on()','app.can_add_part(text)','app.can_hear_part(text)','app.notes_guard(text)','app.recording_drop(uuid,text)','app.recordings_sweep(bigint)','app.notes_tick()','app.recordings_clean()',
    'public.notes_ready()','public.meeting_part_add(uuid,int,text,bigint,numeric,numeric,text)','public.meeting_job_ready(uuid,int,boolean)','public.meeting_job_retry(uuid)','public.meeting_recording_parts(uuid)','public.recordings_stored()',
    'public.notes_tick_ok(text)','public.notes_claim(text)','public.notes_part_done(text,uuid,int,jsonb)','public.notes_note_done(text,uuid,int,int,jsonb)','public.notes_wait(text,uuid,int)','public.notes_fail(text,uuid,text,boolean)','public.notes_result(text,uuid,jsonb,jsonb,jsonb)',
    'public.recording_deletes_next()','public.recording_deletes_done(text[])'] loop
    execute 'revoke execute on function ' || f || ' from public, anon, authenticated';
  end loop;
end $$;
grant execute on function app.can_add_part(text), app.can_hear_part(text), public.notes_ready(), public.meeting_part_add(uuid,int,text,bigint,numeric,numeric,text), public.meeting_job_ready(uuid,int,boolean),
  public.meeting_job_retry(uuid), public.meeting_recording_parts(uuid), public.recordings_stored() to authenticated;
-- Called by the CRM server with the public key plus the secret, checked inside.
grant execute on function public.notes_tick_ok(text), public.notes_claim(text), public.notes_part_done(text,uuid,int,jsonb), public.notes_note_done(text,uuid,int,int,jsonb), public.notes_wait(text,uuid,int),
  public.notes_fail(text,uuid,text,boolean), public.notes_result(text,uuid,jsonb,jsonb,jsonb) to anon, authenticated;
grant execute on function public.recording_deletes_next(), public.recording_deletes_done(text[]) to service_role;

-- Private bucket: only the person recording can add parts to their own open job; only people who can see the meeting can play them.
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('recordings', 'recordings', false, 26214400, array['audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav']) on conflict (id) do nothing;
  execute $p$create policy "recordings: add parts to my own recording" on storage.objects for insert to authenticated with check (bucket_id = 'recordings' and app.can_add_part((storage.foldername(name))[1]))$p$;
  execute $p$create policy "recordings: play if you can see the meeting" on storage.objects for select to authenticated using (bucket_id = 'recordings' and app.can_hear_part((storage.foldername(name))[1]))$p$;
exception when others then raise notice 'Supabase Storage not set up here (%).', sqlerrm; end $$;
