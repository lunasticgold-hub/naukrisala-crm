-- Undo a finished task: it goes back exactly as it was (status and progress). Before this, a reopened task stayed at 100%.
-- Does not depend on 0024.
alter table public.tasks add column done_from jsonb;

create or replace function app.task_defaults() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.department_id is null then
    select ud.department_id into new.department_id from public.user_departments ud join public.departments d on d.id = ud.department_id
    where ud.user_id = new.assignee_id order by (d.lead_user_id = new.assignee_id) desc nulls last, d.sort limit 1;
  end if;
  if new.status = 'blocked' and (tg_op = 'INSERT' or old.status <> 'blocked') then new.blocked_at := now(); new.blocked_escalated_at := null;
  elsif new.status <> 'blocked' then new.blocked_at := null; end if;
  if tg_op = 'UPDATE' then
    if new.status = 'completed' and old.status <> 'completed' then new.done_from := jsonb_build_object('status', old.status, 'progress', old.progress_percent);
    elsif old.status = 'completed' and new.status <> 'completed' then
      if new.progress_percent = old.progress_percent then new.progress_percent := coalesce((old.done_from->>'progress')::int, 0); end if;
      new.done_from := null; end if;
  end if;
  if new.status = 'completed' then new.progress_percent := 100; end if;
  return new;
end $$;

-- The person it is for, the person who gave it, their manager or the Admin. Returns the status it went back to.
create function public.task_undo(p_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare t public.tasks; s text; begin
  select * into t from public.tasks where id = p_id for update;
  if t.id is null or not app.can_see_task(p_id) then raise exception 'Task not found.' using errcode = 'P0001'; end if;
  if t.content_id is not null then raise exception 'This is linked to Content Studio. Open it there to change it.' using errcode = 'P0001'; end if;
  if not (t.assignee_id = auth.uid() or t.assigner_id = auth.uid() or app.is_admin() or app.can_see_user(t.assignee_id)) then raise exception 'Only the assignee or their manager can change this task.' using errcode = '42501'; end if;
  if t.status <> 'completed' then return t.status::text; end if; -- second tap
  s := coalesce(t.done_from->>'status', 'todo');
  update public.tasks set status = s::public.task_status, completed_at = null, updated_at = now() where id = p_id;
  perform app.log(t.lead_id, 'task', 'Marked not done: ' || t.title, jsonb_build_object('task_id', p_id, 'status', s), case when t.lead_id is null then p_id end);
  return s;
end $$;
revoke execute on function public.task_undo(uuid) from public, anon;
grant execute on function public.task_undo(uuid) to authenticated;
