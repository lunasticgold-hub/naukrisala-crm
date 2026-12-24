-- The CRM keeps no sound any more: only text. Recording and sound upload are refused in the database, not just hidden.
-- Apply together with the app version that has no Record button. Notes and transcripts already made stay.
update public.app_settings set value = value || '{"no_sound": true}' where key = 'note_taker';
alter function public.meeting_job_create(uuid, text, text, bigint) rename to meeting_job_create_old;
alter function public.meeting_job_create_old(uuid, text, text, bigint) set schema app;
create function public.meeting_job_create(p_meeting uuid, p_source text, p_file text default null, p_size bigint default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_source is distinct from 'transcript' and app.note_set('no_sound') then raise exception 'The CRM no longer keeps recordings. Send the note taker, or add a written transcript.' using errcode = 'P0001'; end if;
  return app.meeting_job_create_old(p_meeting, p_source, p_file, p_size);
end $$;
create or replace function app.can_add_part(p_folder text) returns boolean language sql stable security definer set search_path = '' as $$
  select not app.note_set('no_sound') and app.is_active_user() and exists (select 1 from public.meeting_jobs where id::text = p_folder and status = 'waiting_upload' and created_by = auth.uid())
$$;
revoke execute on function app.meeting_job_create_old(uuid, text, text, bigint) from public, anon, authenticated;
revoke execute on function public.meeting_job_create(uuid, text, text, bigint) from public, anon;
grant execute on function public.meeting_job_create(uuid, text, text, bigint) to authenticated;
