-- "NaukriSala Notes" joins Google Meet by itself, listens, and leaves only text. No sound is stored here or on its server.
-- Everything stays off until the Admin switches it on (app_settings note_taker.bot_on). The server only calls out to note_bot_sync.
-- A meeting's run: scheduled → joining → lobby → listening → writing → done | failed | skipped | cancelled.

alter table public.meetings drop constraint meetings_bot_status_check;
alter table public.meetings add constraint meetings_bot_status_check check (bot_status in ('will_join','joining','waiting_admit','recording','left','removed','skipped','not_connected','manual','failed'));

create table public.note_bot_runs (
  id uuid primary key default gen_random_uuid(), meeting_id uuid not null references public.meetings on delete cascade,
  state text not null default 'scheduled' check (state in ('scheduled','joining','lobby','listening','writing','done','failed','skipped','cancelled')),
  why text, from_calendar boolean not null default false, join_at timestamptz not null, until timestamptz not null,
  partial boolean not null default false, left_n int not null default 0, lost int not null default 0,
  timeline jsonb not null default '[]', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index note_bot_one_open on public.note_bot_runs (meeting_id) where state in ('scheduled','joining','lobby','listening','writing');
create index note_bot_due_idx on public.note_bot_runs (join_at) where state = 'scheduled';
create table public.note_bot_lines (
  run_id uuid not null references public.note_bot_runs on delete cascade, id text not null,
  speaker text not null default '', text text not null, start_s numeric not null default 0, end_s numeric, lang text, unclear boolean not null default false,
  at timestamptz not null default now(), primary key (run_id, id)
);
-- Orders and the server's pulse are nobody's business but the functions'.
create table app.note_bot_orders (run_id uuid primary key references public.note_bot_runs on delete cascade, what text not null check (what in ('leave','discard')), at timestamptz not null default now());
create table app.note_bot_server (id int primary key default 1 check (id = 1), seen_at timestamptz, health jsonb not null default '{}', check_now boolean not null default false, told_down boolean not null default false, calendar_at timestamptz, calendar_error text);
insert into app.note_bot_server default values;

alter table public.note_bot_runs enable row level security; alter table public.note_bot_lines enable row level security;
revoke all on public.note_bot_runs, public.note_bot_lines from anon, authenticated;
revoke all on app.note_bot_orders, app.note_bot_server from public, anon, authenticated;
grant select on public.note_bot_runs, public.note_bot_lines to authenticated;
create policy "see runs of my meetings" on public.note_bot_runs for select to authenticated using (app.can_see_meeting(meeting_id));
create policy "see lines of my meetings" on public.note_bot_lines for select to authenticated using (exists (select 1 from public.note_bot_runs r where r.id = run_id and app.can_see_meeting(r.meeting_id)));

---------------------------------------------------------------- helpers
create function app.note_set(p_key text) returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select (value->>p_key)::boolean from public.app_settings where key = 'note_taker'), false) $$;
create function app.note_admin() returns uuid language sql stable security definer set search_path = '' as
$$ select id from public.users where role = 'admin' and is_active and removed_at is null order by created_at limit 1 $$;
create function app.note_tell(p_title text, p_body text, p_link text) returns void language sql security definer set search_path = '' as
$$ insert into public.notifications (user_id, kind, title, body, link) select id, 'escalation', p_title, p_body, p_link from public.users where role = 'admin' and is_active and removed_at is null $$;
create function app.note_online() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select seen_at > now() - interval '2 minutes' from app.note_bot_server where id = 1), false) $$;

create function app.note_move(p_run uuid, p_state text, p_why text default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.note_bot_runs; v_bot text;
begin
  update public.note_bot_runs set state = p_state, why = coalesce(p_why, why), updated_at = now(), timeline = timeline || jsonb_build_object('s', p_state, 'at', now())
    where id = p_run and state <> p_state returning * into r;
  if r.id is null then return; end if;
  v_bot := case p_state when 'joining' then 'joining' when 'lobby' then 'waiting_admit' when 'listening' then 'recording' when 'writing' then 'left' when 'done' then 'left' when 'failed' then 'failed' when 'skipped' then 'skipped' when 'cancelled' then 'skipped' else 'will_join' end;
  update public.meetings set bot_status = case when bot_status = 'removed' and p_state <> 'scheduled' then 'removed' else v_bot end,
    status = case p_state when 'joining' then 'bot_joining' when 'listening' then 'recording' when 'writing' then 'processing' when 'failed' then 'failed' when 'cancelled' then 'cancelled' else status end, updated_at = now()
    where id = r.meeting_id;
end $$;

-- The meeting is over: the text becomes the transcript and the CRM's own notes step takes it from there. Nothing heard = said plainly.
create function app.note_finish(p_run uuid, p_why text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.note_bot_runs; m public.meetings; v_segs jsonb; v_partial boolean; v_discard boolean;
begin
  select * into r from public.note_bot_runs where id = p_run for update;
  if r.id is null or r.state in ('done','failed','skipped','cancelled') then return; end if;
  select * into m from public.meetings where id = r.meeting_id;
  v_discard := exists (select 1 from app.note_bot_orders where run_id = p_run and what = 'discard');
  delete from app.note_bot_orders where run_id = p_run;
  if v_discard then
    delete from public.note_bot_lines where run_id = p_run;
    perform app.note_move(p_run, 'done', 'discarded'); update public.meetings set status = 'ready' where id = m.id; return;
  end if;
  select jsonb_agg(jsonb_build_object('speaker', case when l.speaker = '' then 'Speaker not clear' else l.speaker end, 'start', l.start_s, 'end', l.end_s, 'text', l.text) || case when l.unclear then '{"confidence":0.5}' else '{}' end::jsonb order by l.start_s, l.id)
    into v_segs from public.note_bot_lines l where l.run_id = p_run and btrim(l.text) <> '';
  v_partial := p_why in ('stopped','crashed','server_lost','too_long') or r.lost > 0 or (p_why = 'removed_or_ended' and coalesce(m.ends_at > now() + interval '10 minutes', false));
  if v_segs is null then
    perform app.note_move(p_run, 'failed', case when p_why in ('alone','removed_or_ended','stopped','too_long') then 'nothing_heard' else p_why end);
    perform app.meeting_audit('note_taker_failed', m.id, jsonb_build_object('why', p_why));
    if p_why <> 'stopped' then perform app.note_tell('No notes: ' || m.title, 'Open the meeting to see why.', '/meetings/' || m.id); end if;
    return;
  end if;
  update public.note_bot_runs set partial = v_partial where id = p_run;
  perform app.note_move(p_run, 'done', p_why);
  insert into public.meeting_notes (meeting_id) values (m.id) on conflict do nothing;
  -- A second visit to the same meeting adds to what is there.
  update public.meeting_notes set transcript = case when jsonb_array_length(transcript) > 0 then transcript || v_segs else v_segs end where meeting_id = m.id;
  update public.meetings set status = 'processing', partial_at = case when v_partial then coalesce(partial_at, now()) else partial_at end, updated_at = now() where id = m.id;
  insert into public.meeting_jobs (meeting_id, source, status, stage, next_run_at, partial, created_by) values (m.id, 'transcript', 'queued', 'Starting soon', now(), v_partial, coalesce(m.created_by, app.note_admin()));
  delete from public.note_bot_lines where run_id = p_run; -- the text now lives on the meeting
  perform app.meeting_audit('note_taker_finished', m.id, jsonb_build_object('why', p_why, 'partial', v_partial, 'lines', jsonb_array_length(v_segs)));
end $$;

create function app.note_plan(p_meeting uuid, p_join timestamptz, p_until timestamptz, p_calendar boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  insert into public.note_bot_runs (meeting_id, join_at, until, from_calendar, timeline) values (p_meeting, p_join, p_until, p_calendar, jsonb_build_array(jsonb_build_object('s', 'scheduled', 'at', now()))) returning id into v;
  return v;
end $$;

---------------------------------------------------------------- the server (one secret key; only its hash is stored)
create function public.note_bot_key_new() returns text language plpgsql security definer set search_path = '' as $$
declare tok text := 'nsnt_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform app.require_admin();
  insert into app.secrets (key, hash) values ('note_bot', encode(extensions.digest(tok, 'sha256'), 'hex')) on conflict (key) do update set hash = excluded.hash;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'note_taker_key_made', 'setting', 'note_taker', 'Note taker server key');
  return tok;
end $$;

create function public.note_bot_sync(p_token text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.note_bot_runs; d public.note_bot_runs; m public.meetings; s jsonb; v_status text := p->>'status'; v_order text; o_health jsonb; v_check boolean; v_next timestamptz;
begin
  if not exists (select 1 from app.secrets where key = 'note_bot' and hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  select health, check_now into o_health, v_check from app.note_bot_server where id = 1 for update;
  update app.note_bot_server set seen_at = now(), told_down = false, health = case when jsonb_typeof(p->'health') = 'object' then p->'health' else health end, check_now = false where id = 1;
  if (p->'health'->>'ok') = 'false' and p->'health'->>'at' is distinct from o_health->>'at' then
    perform app.note_tell('The note taker needs a check', case when (p->'health'->>'speech') = 'false' then 'Its speech part does not answer.' when (p->'health'->>'browser') = 'false' then 'Its browser does not start.' else 'It cannot open Google Meet.' end || ' Meetings may have no notes until this is fixed.', '/settings/note-taker');
  end if;

  if nullif(p->>'run', '') is not null then
    select * into r from public.note_bot_runs where id = (p->>'run')::uuid for update;
    if r.id is null or r.state in ('done','failed','skipped','cancelled') then return jsonb_build_object('cmd', case when v_status = 'done' then null else 'leave' end, 'run', p->>'run', 'discard', true, 'wait', 2); end if;
    select what into v_order from app.note_bot_orders where run_id = r.id;
    if v_order is distinct from 'discard' then
      for s in select * from jsonb_array_elements(coalesce(p->'segs', '[]')) limit 200 loop
        insert into public.note_bot_lines (run_id, id, speaker, text, start_s, end_s, lang, unclear)
        values (r.id, left(s->>'id', 200), left(coalesce(s->>'speaker', ''), 80), left(coalesce(s->>'text', ''), 8000), coalesce((s->>'start')::numeric, 0), (s->>'end')::numeric, left(s->>'lang', 8), coalesce((s->>'unclear')::boolean, false))
        on conflict (run_id, id) do update set text = excluded.text, unclear = excluded.unclear;
      end loop;
    end if;
    update public.note_bot_runs set left_n = coalesce((p->>'left')::int, 0), lost = coalesce((p->>'lost')::int, 0), updated_at = now() where id = r.id;
    if v_status = 'done' then
      perform app.note_finish(r.id, coalesce(nullif(p->>'why', ''), 'crashed'));
      return jsonb_build_object('wait', 2);
    end if;
    -- Only forwards: a late message never moves a meeting back.
    if v_status in ('joining','lobby','listening','writing') and array_position(array['scheduled','joining','lobby','listening','writing'], v_status) > array_position(array['scheduled','joining','lobby','listening','writing'], r.state) then
      perform app.note_move(r.id, v_status, nullif(p->>'why', ''));
    end if;
    if v_order is not null then return jsonb_build_object('cmd', 'leave', 'run', r.id, 'discard', v_order = 'discard', 'wait', 2); end if;
    return jsonb_build_object('wait', 3);
  end if;

  -- The server is free. Anything the CRM still thinks is running was lost with a restart: keep what was written.
  for d in select * from public.note_bot_runs where state in ('joining','lobby','listening','writing') loop perform app.note_finish(d.id, 'server_lost'); end loop;
  if v_check then return jsonb_build_object('cmd', 'check', 'wait', 2); end if;
  if not app.note_set('bot_on') or app.note_set('paused') then return jsonb_build_object('wait', 20); end if;
  select * into d from public.note_bot_runs where state = 'scheduled' and join_at <= now() and until > now() order by join_at limit 1 for update skip locked;
  if d.id is not null then
    select * into m from public.meetings where id = d.meeting_id;
    perform app.note_move(d.id, 'joining');
    return jsonb_build_object('cmd', 'join', 'run', d.id, 'url', m.link, 'name', coalesce(nullif((select value->>'bot_name' from public.app_settings where key = 'note_taker'), ''), 'NaukriSala Notes'), 'wait', 2,
      'words', coalesce((select value->'vocabulary' from public.app_settings where key = 'note_taker'), '[]') || coalesce((select jsonb_agg(split_part(u.full_name, ' ', 1)) from public.users u where u.is_active and u.removed_at is null and not u.is_sample), '[]'));
  end if;
  select min(join_at) into v_next from public.note_bot_runs where state = 'scheduled' and join_at > now();
  return jsonb_build_object('wait', case when v_next < now() + interval '30 seconds' then 3 else 10 end);
end $$;

---------------------------------------------------------------- people
-- Instant or saved meeting: send it now.
create function public.note_bot_send(p_meeting uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting;
  if m.id is null or not app.can_see_meeting(p_meeting) then raise exception 'Meeting not found.' using errcode = 'P0001'; end if;
  if not app.can_manage_meeting(p_meeting, 'remove') then raise exception 'Only the Admin (or the organising Manager) can send the note taker.' using errcode = '42501'; end if;
  if coalesce(m.link, '') !~* '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?|$)' then raise exception 'This meeting has no Google Meet link. The link looks like https://meet.google.com/abc-defg-hij' using errcode = 'P0001', hint = 'link'; end if;
  if not app.note_set('bot_on') then raise exception 'The note taker is not switched on yet. The Admin does this in Settings → Note taker.' using errcode = 'P0001'; end if;
  if app.note_set('paused') then raise exception 'The note taker is paused for all meetings.' using errcode = 'P0001'; end if;
  if not app.note_online() then raise exception 'The note taker''s server is offline, so it cannot join now.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.note_bot_runs where state in ('joining','lobby','listening') and meeting_id <> p_meeting) then raise exception 'The note taker is in another meeting. It can be in one meeting at a time.' using errcode = 'P0001'; end if;
  update public.note_bot_runs set join_at = now(), until = greatest(until, now() + interval '3 hours') where meeting_id = p_meeting and state = 'scheduled';
  if not found then
    if exists (select 1 from public.note_bot_runs where meeting_id = p_meeting and state in ('joining','lobby','listening','writing')) then raise exception 'The note taker is already in this meeting.' using errcode = 'P0001'; end if;
    perform app.note_plan(p_meeting, now(), now() + interval '3 hours', false);
  end if;
  update public.meetings set bot_status = 'will_join', status = 'scheduled', updated_at = now() where id = p_meeting;
  perform app.meeting_audit('note_taker_sent', p_meeting);
  return p_meeting;
end $$;

create function public.note_bot_switch(p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if p_on and not exists (select 1 from app.secrets where key = 'note_bot') then raise exception 'Make the server key first.' using errcode = 'P0001'; end if;
  update public.app_settings set value = value || jsonb_build_object('bot_on', p_on) where key = 'note_taker';
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), case when p_on then 'note_taker_on' else 'note_taker_off' end, 'setting', 'note_taker', 'AI note taker');
end $$;
create function public.note_bot_check() returns void language plpgsql security definer set search_path = '' as $$
begin perform app.require_admin(); update app.note_bot_server set check_now = true where id = 1; end $$;
create function public.note_bot_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_active_user() then return null; end if;
  return jsonb_build_object('on', app.note_set('bot_on'), 'online', app.note_online()) || case when app.is_admin() then (select jsonb_build_object('key', exists (select 1 from app.secrets where key = 'note_bot'), 'seen_at', seen_at, 'health', health, 'calendar_at', calendar_at, 'calendar_error', calendar_error) from app.note_bot_server where id = 1) else '{}' end;
end $$;

-- Remove, skip and pause: same screens and rules as before, plus the order to the server.
alter function public.meeting_remove_bot(uuid, text, boolean, text) rename to meeting_remove_bot_old;
alter function public.meeting_remove_bot_old(uuid, text, boolean, text) set schema app;
create function public.meeting_remove_bot(p_id uuid, p_scope text, p_keep boolean default true, p_reason text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; r record; v_series text;
begin
  v := app.meeting_remove_bot_old(p_id, p_scope, p_keep, p_reason);
  select * into r from public.note_bot_runs where meeting_id = p_id and state in ('scheduled','joining','lobby','listening','writing');
  if r.state = 'scheduled' then perform app.note_move(r.id, 'skipped', 'skipped_here');
  elsif r.state is not null then
    insert into app.note_bot_orders (run_id, what) values (r.id, case when p_keep then 'leave' else 'discard' end) on conflict (run_id) do update set what = excluded.what;
    if not p_keep then delete from public.note_bot_lines where run_id = r.id; end if;
  end if;
  if p_scope = 'series' then
    select series_key into v_series from public.meetings where id = p_id;
    for r in select n.id from public.note_bot_runs n join public.meetings m on m.id = n.meeting_id where n.state = 'scheduled' and m.series_key = v_series loop perform app.note_move(r.id, 'skipped', 'skipped_series'); end loop;
  end if;
  return v;
end $$;
alter function public.meeting_add_bot(uuid, text) rename to meeting_add_bot_old;
alter function public.meeting_add_bot_old(uuid, text) set schema app;
create function public.meeting_add_bot(p_id uuid, p_scope text default 'this') returns void language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  perform app.meeting_add_bot_old(p_id, p_scope);
  if not app.note_set('bot_on') then return; end if;
  for m in select x.* from public.meetings x where x.starts_at > now() - interval '3 hours' and x.link ilike 'https://meet.google.com/%'
      and (x.id = p_id or (p_scope in ('series','all') and x.series_key = (select series_key from public.meetings where id = p_id)))
      and not exists (select 1 from public.note_bot_runs n where n.meeting_id = x.id and n.state in ('scheduled','joining','lobby','listening','writing')) loop
    perform app.note_plan(m.id, m.starts_at - interval '1 minute', coalesce(m.ends_at, m.starts_at + interval '2 hours'), m.calendar_event_id is not null);
    update public.meetings set bot_status = 'will_join', status = 'scheduled' where id = m.id;
  end loop;
end $$;

---------------------------------------------------------------- Google Calendar → meetings (read by the CRM server; the key is new each time)
create function public.google_sealed_for_notes(p_key text) returns jsonb language sql stable security definer set search_path = '' as
$$ select case when public.notes_tick_ok(p_key) then (select jsonb_build_object('enc', enc_refresh, 'email', email) from app.google_account where id = 1) end $$;

create function public.note_bot_calendar(p_key text, p_events jsonb, p_to timestamptz, p_error text default null) returns int language plpgsql security definer set search_path = '' as $$
declare e jsonb; v_id uuid; v_admin uuid := app.note_admin(); v_start timestamptz; v_end timestamptz; v_series text; r record; v_state text; n int := 0; a text;
begin
  if not public.notes_tick_ok(p_key) then raise exception 'Not allowed.' using errcode = '42501'; end if;
  if p_error is not null then
    if exists (select 1 from app.note_bot_server where id = 1 and calendar_error is null) then perform app.note_tell('The note taker cannot read your calendar', left(p_error, 200), '/settings/note-taker'); end if;
    update app.note_bot_server set calendar_error = left(p_error, 200) where id = 1; return 0;
  end if;
  update app.note_bot_server set calendar_at = now(), calendar_error = null where id = 1;
  if not app.note_set('bot_on') or v_admin is null then return 0; end if;
  for e in select * from jsonb_array_elements(coalesce(p_events, '[]')) limit 100 loop
    v_start := (e->>'start')::timestamptz; v_end := (e->>'end')::timestamptz; v_series := nullif(e->>'series', '');
    if coalesce(e->>'link', '') !~* '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?|$)' or v_end <= now() then continue; end if;
    select id into v_id from public.meetings where calendar_event_id = e->>'id';
    if v_id is null then
      insert into public.meetings (title, platform, link, starts_at, ends_at, organiser_id, series_key, bot_status, created_by, calendar_event_id)
      values (left(case when char_length(btrim(coalesce(e->>'title', ''))) < 2 then 'Meeting' else btrim(e->>'title') end, 200), 'google_meet', e->>'link', v_start, v_end, v_admin, v_series, 'will_join', v_admin, e->>'id') returning id into v_id;
      insert into public.meeting_notes (meeting_id) values (v_id);
      insert into public.meeting_attendees (meeting_id, user_id, display_name, email) select v_id, u.id, u.full_name, u.email from public.users u where u.id = v_admin;
      for a in select lower(x) from jsonb_array_elements_text(coalesce(e->'attendees', '[]')) x loop
        insert into public.meeting_attendees (meeting_id, user_id, display_name, email) select v_id, u.id, u.full_name, u.email from public.users u where lower(u.email) = a and u.is_active and u.id <> v_admin and not exists (select 1 from public.meeting_attendees y where y.meeting_id = v_id and y.user_id = u.id);
      end loop;
      perform app.meeting_audit('meeting_from_calendar', v_id);
    else
      update public.meetings set link = e->>'link', starts_at = v_start, ends_at = v_end, series_key = coalesce(v_series, series_key), title = case when char_length(btrim(coalesce(e->>'title', ''))) >= 2 and title = 'Meeting' then left(btrim(e->>'title'), 200) else title end
        where id = v_id and status in ('scheduled','cancelled') and (link, starts_at, ends_at, series_key) is distinct from (e->>'link', v_start, v_end, coalesce(v_series, series_key));
    end if;
    select * into r from public.note_bot_runs where meeting_id = v_id order by created_at desc limit 1;
    if r.id is null or (r.state = 'cancelled' and v_start > now()) then
      v_state := (select bot_status from public.meetings where id = v_id);
      if v_state in ('removed','manual') then continue; end if; -- already said no to this one
      if v_series is not null and (select value->'removed_series' ? v_series from public.app_settings where key = 'note_taker') then update public.meetings set bot_status = 'removed' where id = v_id; continue; end if;
      perform app.note_plan(v_id, v_start - interval '1 minute', v_end, true);
      update public.meetings set bot_status = 'will_join', status = 'scheduled' where id = v_id; n := n + 1;
    elsif r.state = 'scheduled' then
      update public.note_bot_runs set join_at = v_start - interval '1 minute', until = v_end where id = r.id and (join_at, until) is distinct from (v_start - interval '1 minute', v_end);
    end if;
  end loop;
  -- Cancelled, declined or moved away in the calendar: do not turn up.
  for r in select b.id from public.note_bot_runs b join public.meetings m on m.id = b.meeting_id where b.state = 'scheduled' and b.from_calendar and m.starts_at > now() and m.starts_at < p_to
      and not exists (select 1 from jsonb_array_elements(coalesce(p_events, '[]')) x where x->>'id' = m.calendar_event_id) loop perform app.note_move(r.id, 'cancelled', 'calendar_gone'); end loop;
  return n;
end $$;

---------------------------------------------------------------- once a minute
create function app.note_bot_tick(p_net boolean default true) returns void language plpgsql security definer set search_path = '' as $$
declare r record; k text; v_site text := coalesce((select value->>'url' from public.app_settings where key = 'site'), 'https://naukrisala-crm.vercel.app'); v_on boolean := app.note_set('bot_on'); v_busy boolean;
begin
  -- The server went silent in the middle of a meeting.
  for r in select id from public.note_bot_runs where state in ('joining','lobby','listening','writing') and updated_at < now() - interval '3 minutes' loop perform app.note_finish(r.id, 'server_lost'); end loop;
  v_busy := exists (select 1 from public.note_bot_runs where state in ('joining','lobby','listening','writing'));
  for r in select b.*, m.title from public.note_bot_runs b join public.meetings m on m.id = b.meeting_id where b.state = 'scheduled' and b.join_at < now() - interval '2 minutes' loop
    if app.note_set('paused') or not v_on then if r.until <= now() then perform app.note_move(r.id, 'skipped', 'paused'); end if;
    elsif v_busy then if r.join_at < now() - interval '5 minutes' then perform app.note_move(r.id, 'skipped', 'busy'); perform app.note_tell('No notes: ' || r.title, 'The note taker was still in another meeting.', '/meetings/' || r.meeting_id); end if;
    elsif r.until <= now() then perform app.note_move(r.id, 'failed', 'offline');
    elsif r.why is distinct from 'offline' and not app.note_online() then -- it can still come late if the server returns
      update public.note_bot_runs set why = 'offline' where id = r.id;
      perform app.note_tell('The note taker did not join: ' || r.title, 'Its server is offline.', '/meetings/' || r.meeting_id);
    end if;
  end loop;
  if v_on and exists (select 1 from app.note_bot_server where id = 1 and not told_down and seen_at < now() - interval '15 minutes') then
    update app.note_bot_server set told_down = true where id = 1;
    perform app.note_tell('The note taker''s server is offline', 'It has not answered for 15 minutes. Meetings will have no notes until it is back.', '/settings/note-taker');
  end if;
  if p_net and v_on and not app.note_set('paused') and extract(minute from now())::int % 3 = 0 and exists (select 1 from app.google_account where id = 1) then
    delete from app.notes_tick_keys where created_at < now() - interval '5 minutes';
    k := encode(extensions.gen_random_bytes(24), 'hex'); insert into app.notes_tick_keys (key) values (k);
    perform net.http_post(url := v_site || '/api/notes/calendar', body := '{}'::jsonb, headers := jsonb_build_object('content-type', 'application/json', 'x-notes-key', k));
  end if;
end $$;
do $$ begin perform cron.schedule('naukrisala-note-bot', '* * * * *', 'select app.note_bot_tick()'); exception when others then raise notice 'pg_cron not available here: %', sqlerrm; end $$;

---------------------------------------------------------------- rights
do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'app' and p.proname in ('note_set','note_admin','note_tell','note_online','note_move','note_finish','note_plan','note_bot_tick','meeting_remove_bot_old','meeting_add_bot_old'))
       or (n.nspname = 'public' and p.proname in ('note_bot_key_new','note_bot_sync','note_bot_send','note_bot_switch','note_bot_check','note_bot_state','meeting_remove_bot','meeting_add_bot','google_sealed_for_notes','note_bot_calendar')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function public.note_bot_key_new(), public.note_bot_send(uuid), public.note_bot_switch(boolean), public.note_bot_check(), public.note_bot_state(), public.meeting_remove_bot(uuid, text, boolean, text), public.meeting_add_bot(uuid, text) to authenticated;
grant execute on function public.note_bot_sync(text, jsonb), public.google_sealed_for_notes(text), public.note_bot_calendar(text, jsonb, timestamptz, text) to anon, authenticated;
