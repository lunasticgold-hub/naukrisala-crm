-- Adding a meeting from Google Calendar always failed ("id" could mean the variable or the column). Same steps, clear names.
create or replace function public.meeting_from_calendar(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; e text;
begin
  perform app.require_admin();
  select m.id into v_id from public.meetings m where m.calendar_event_id = p->>'event_id';
  if v_id is not null then return v_id; end if;
  v_id := public.meeting_create(p);
  update public.meetings m set calendar_event_id = p->>'event_id' where m.id = v_id;
  for e in select lower(x) from jsonb_array_elements_text(coalesce(p->'team_emails', '[]')) x loop
    insert into public.meeting_attendees (meeting_id, user_id, display_name, email) select v_id, u.id, u.full_name, u.email from public.users u
      where lower(u.email) = e and u.is_active and u.id <> auth.uid() and not exists (select 1 from public.meeting_attendees a where a.meeting_id = v_id and a.user_id = u.id);
  end loop;
  return v_id;
end $$;
