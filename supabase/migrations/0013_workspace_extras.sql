-- Workspace extras: who sees the calling screens, and private task attachments (Supabase Storage, free 1 GB).

create function public.in_calling_me() returns boolean language sql stable security definer set search_path = '' as
$$ select app.is_active_user() and (app.my_role() <> 'caller' or app.in_calling()) $$;
revoke execute on function public.in_calling_me() from public, anon;
grant execute on function public.in_calling_me() to authenticated;

-- Attachments live in a private bucket under task/<task id>/…; only people who can see the task can upload or open them (10 MB each).
do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('attachments', 'attachments', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','image/gif','application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation','text/plain','text/csv','video/mp4','audio/mpeg','audio/mp4'])
  on conflict (id) do nothing;
  execute $p$create policy "task attachments: upload if you can see the task" on storage.objects for insert to authenticated
    with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = 'task' and app.can_see_task(((storage.foldername(name))[2])::uuid))$p$;
  execute $p$create policy "task attachments: open if you can see the task" on storage.objects for select to authenticated
    using (bucket_id = 'attachments' and (storage.foldername(name))[1] = 'task' and app.can_see_task(((storage.foldername(name))[2])::uuid))$p$;
exception when others then
  raise notice 'Supabase Storage not set up here (%); attachments stay link-only.', sqlerrm;
end $$;
