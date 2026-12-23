-- Repairs from the audit of 24 Dec 2026. Each one has a regression test in tests/audit.mts.

-- Changes one exact piece of an existing function, and stops if that piece is not there. Removed at the end.
create function app.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql set search_path = '' as $$
declare d text := pg_get_functiondef(p_fn); begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception 'patch does not fit %', p_fn; end if;
  execute replace(d, p_old, p_new); end $$;

-- A1 (P1): saving "Edit lead" wrote every field again, so an older open form undid someone else's change. Now only the fields sent are written.
create or replace function public.lead_update(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare l public.leads := app.lead_check(p_id); m text; w text; begin
  select * into l from public.leads where id = p_id for update;
  m := case when p ? 'mobile' then app.mobile(p->>'mobile') else l.mobile end;
  if m is null then raise exception 'Enter a 10-digit Indian mobile number.' using errcode = 'P0001', hint = 'mobile'; end if;
  if m <> l.mobile and exists (select 1 from public.leads where mobile = m) then raise exception 'This mobile number is already a lead.' using errcode = 'P0001', hint = 'mobile'; end if;
  if nullif(btrim(p->>'whatsapp'), '') is not null and app.mobile(p->>'whatsapp') is null then raise exception 'Enter a 10-digit Indian WhatsApp number, or leave it empty to use the mobile.' using errcode = 'P0001', hint = 'whatsapp'; end if;
  w := case when p ? 'whatsapp' then coalesce(app.mobile(p->>'whatsapp'), m) when l.whatsapp is not distinct from l.mobile then m else l.whatsapp end;
  update public.leads set full_name = coalesce(nullif(btrim(p->>'full_name'), ''), full_name), mobile = m, whatsapp = w,
    email = case when p ? 'email' then nullif(lower(btrim(p->>'email')), '') else email end, city = case when p ? 'city' then nullif(btrim(p->>'city'), '') else city end,
    state = case when p ? 'state' then nullif(btrim(p->>'state'), '') else state end, graduation_year = case when p ? 'graduation_year' then nullif(p->>'graduation_year', '')::int else graduation_year end,
    current_profile = case when p ? 'current_profile' then nullif(btrim(p->>'current_profile'), '') else current_profile end,
    experience_years = case when p ? 'experience_years' then nullif(p->>'experience_years', '')::numeric else experience_years end,
    current_company = case when p ? 'current_company' then nullif(btrim(p->>'current_company'), '') else current_company end,
    course = case when p ? 'course' then nullif(p->>'course', '') else course end, source = coalesce(nullif(p->>'source', ''), source),
    preferred_channel = coalesce(nullif(p->>'preferred_channel', ''), preferred_channel), priority = coalesce(nullif(p->>'priority', ''), priority), updated_at = now()
  where id = p_id;
  perform app.log(p_id, 'edit', 'Lead details updated');
end $$;

-- A2 (P2): the same call saved twice (slow network, second tap) made two calls and two follow-ups.
select app.patch_fn('public.call_log(uuid,public.call_outcome,integer,text,timestamptz,public.lead_stage,text,timestamptz)',
  E'  label := initcap(replace(p_outcome::text, ''_'', '' ''));\n',
  E'  label := initcap(replace(p_outcome::text, ''_'', '' ''));\n  perform 1 from public.leads where id = p_lead for update;\n  select id, task_id into cid, tid from public.calls where lead_id = p_lead and caller_id = auth.uid() and outcome = p_outcome and note is not distinct from nullif(btrim(p_note), '''') and next_follow_up_at is not distinct from p_next and created_at > now() - interval ''20 seconds'' limit 1;\n  if cid is not null then return jsonb_build_object(''call_id'', cid, ''task_id'', tid, ''stage'', (select stage from public.leads where id = p_lead)); end if;\n');

-- A3 (P2): two people (or two taps) at the same moment sent the new owner two notices, and proof of work was announced twice.
select app.patch_fn('public.lead_assign(uuid[],uuid)', 'for l in select * from public.leads where id = any(p_ids) loop', 'for l in select * from public.leads where id = any(p_ids) order by id for update loop');
select app.patch_fn('public.task_set_status(uuid,public.task_status,text)', E'  select * into t from public.tasks where id = p_id;\n', E'  select * into t from public.tasks where id = p_id for update;\n');
select app.patch_fn('public.task_set_status(uuid,public.task_status,text)', E'  update public.tasks set status = p_status, updated_at = now(),', E'  if t.status = p_status and p_status in (''completed'', ''submitted'') and (p_status = ''completed'' or t.proof is not distinct from btrim(p_text)) then return; end if; -- already done\n  update public.tasks set status = p_status, updated_at = now(),');

-- A4 (P2): the 8-character password rule existed only on the screen. The server accepted any password, even an empty one.
create function app.password_ok(p text) returns void language plpgsql set search_path = '' as $$
begin if char_length(coalesce(p, '')) not between 8 and 72 then raise exception 'Use at least 8 characters.' using errcode = 'P0001', hint = 'password'; end if; end $$;
create or replace function app.set_password(p_id uuid, p_password text) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.password_ok(p_password);
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_id; end $$;
select app.patch_fn('app.new_login(text,text)', E'begin\n  if exists', E'begin\n  perform app.password_ok(p_password);\n  if exists');

-- A5 (P2): every member could fetch the founder's Google account address and its locked access token. Now only the CRM server can:
-- it shows a proof made from its Google secret; the database keeps only the hash of that proof.
drop function public.google_save(text, text, text);
create function public.google_save(p_email text, p_scopes text, p_enc text, p_proof text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if char_length(coalesce(p_proof, '')) < 32 then raise exception 'Could not save. Try again.' using errcode = 'P0001'; end if;
  insert into app.google_account (id, email, scopes, enc_refresh, connected_by) values (1, lower(p_email), p_scopes, p_enc, auth.uid())
  on conflict (id) do update set email = excluded.email, scopes = excluded.scopes, enc_refresh = excluded.enc_refresh, connected_at = now(), connected_by = auth.uid();
  insert into app.secrets (key, hash) values ('google_server', encode(extensions.digest(p_proof, 'sha256'), 'hex')) on conflict (key) do update set hash = excluded.hash;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'google_connected', 'setting', 'google', lower(p_email));
end $$;
drop function public.google_sealed_for_booking();
create function public.google_sealed_for_booking(p_proof text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when app.is_active_user() and exists (select 1 from app.secrets where key = 'google_server' and hash = encode(extensions.digest(coalesce(p_proof, ''), 'sha256'), 'hex'))
    then (select jsonb_build_object('enc', enc_refresh, 'scopes', scopes, 'email', email) from app.google_account where id = 1) end $$;
-- An account connected before this change keeps working: the server adds its proof once, the next time the Admin opens the CRM.
create function public.google_link_server(p_proof text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_admin();
  if char_length(coalesce(p_proof, '')) < 32 or not exists (select 1 from app.google_account) then return; end if;
  insert into app.secrets (key, hash) values ('google_server', encode(extensions.digest(p_proof, 'sha256'), 'hex')) on conflict (key) do nothing;
end $$;
revoke execute on function public.google_save(text, text, text, text), public.google_sealed_for_booking(text), public.google_link_server(text), app.password_ok(text) from public, anon, authenticated;
grant execute on function public.google_save(text, text, text, text), public.google_sealed_for_booking(text), public.google_link_server(text) to authenticated;

-- A6 (P2): the retired separate server's 18 functions were still reachable from the internet. Nothing uses them now.
do $$ declare f record; begin
  for f in select p.oid::regprocedure::text s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (p.proname like 'worker\_%' or p.proname in ('admin_new_worker_token', 'wa_request', 'meeting_play_ticket', 'server_public', 'server_configured')) loop
    execute 'revoke execute on function ' || f.s || ' from public, anon, authenticated'; end loop; end $$;
delete from app.secrets where key = 'worker_token';

drop function app.patch_fn(regprocedure, text, text);
