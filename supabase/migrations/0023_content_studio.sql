-- Content Studio: topics for reels, carousels, posts and stories; private uploads; versioned review; manual publishing record.
-- People: the owner (a Member, e.g. Divyanka) creates; Managers approve production (Tanisha); Admin gives final approval (Abhigyan).
-- content_items is the source of truth. The linked row in tasks only mirrors its status and deadline.
-- The draft belongs to the owner alone. Reviewers see what was submitted, as fixed versions.

create table public.content_items (
  id uuid primary key, title text not null check (char_length(btrim(title)) between 3 and 160),
  format text not null check (format in ('reel','carousel','static','story')),
  platform text not null check (platform in ('Instagram','LinkedIn','YouTube','Facebook','WhatsApp','Other')),
  audience text, takeaway text, angle text, cta text, links text[] not null default '{}', course text, campaign text,
  priority text not null default 'normal' check (priority in ('urgent','high','normal','low')),
  due_at timestamptz not null, publish_at timestamptz,
  owner_id uuid not null references public.users, assigner_id uuid references public.users,
  status text not null default 'assigned' check (status in ('assigned','in_progress','submitted','changes_requested','production_approved','final_approved','scheduled','published','cancelled')),
  current_version int not null default 0, hook text, visual text,
  published_platform text, published_url text, published_at timestamptz, published_version int, published_by uuid references public.users,
  is_sample boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index content_items_owner_idx on public.content_items (owner_id, status);
create index content_items_due_idx on public.content_items (status, due_at);

create table public.content_drafts (item_id uuid primary key references public.content_items on delete cascade, fields jsonb not null default '{}', rev int not null default 0, saved_at timestamptz);

create table public.content_media (
  id uuid primary key default gen_random_uuid(), item_id uuid not null references public.content_items on delete cascade,
  kind text not null check (kind in ('video','image','cover')), path text not null unique, name text not null, mime text not null, bytes bigint not null,
  width int, height int, seconds numeric, pos int not null default 0,
  status text not null default 'uploading' check (status in ('uploading','ready','removed')), in_draft boolean not null default true, submitted boolean not null default false,
  uploaded_by uuid references public.users, created_at timestamptz not null default now()
);
create index content_media_item_idx on public.content_media (item_id);

create table public.content_versions (
  item_id uuid not null references public.content_items on delete cascade, n int not null,
  fields jsonb not null, media uuid[] not null, cover uuid, fingerprint text not null,
  submitted_by uuid references public.users, submitted_at timestamptz not null default now(),
  changes_by uuid references public.users, changes_at timestamptz, changes_note text,
  production_by uuid references public.users, production_at timestamptz, final_by uuid references public.users, final_at timestamptz,
  primary key (item_id, n)
);
create table public.content_checks (
  item_id uuid not null, n int not null, key text not null check (key in ('logo','no_captions','phone_clear','credits','one_cta')),
  value text not null check (value in ('yes','no','na')), checked_by uuid references public.users, checked_at timestamptz not null default now(),
  primary key (item_id, n, key), foreign key (item_id, n) references public.content_versions on delete cascade
);
create table public.content_comments (
  id uuid primary key, item_id uuid not null, n int not null, parent_id uuid references public.content_comments on delete cascade,
  author_id uuid references public.users on delete set null, author_name text not null,
  field text not null default 'general' check (field in ('general','video','cover','hook','script','ending','design','caption','hashtags','cta','source','claim')),
  at_seconds numeric check (at_seconds is null or at_seconds between 0 and 7200),
  body text not null check (char_length(btrim(body)) between 1 and 2000), must_fix boolean not null default false,
  fixed_at timestamptz, created_at timestamptz not null default now(),
  foreign key (item_id, n) references public.content_versions on delete cascade
);
create index content_comments_item_idx on public.content_comments (item_id, n, created_at);
-- What happened, in order. One approval of each kind per version, whatever is clicked.
create table public.content_events (
  id bigint generated always as identity primary key, item_id uuid not null references public.content_items on delete cascade, n int,
  kind text not null, detail text, actor_id uuid references public.users on delete set null, actor_name text not null, created_at timestamptz not null default now()
);
create index content_events_item_idx on public.content_events (item_id, id);
create unique index content_events_once on public.content_events (item_id, n, kind) where kind in ('submitted','changes_requested','production_approved','final_approved');
create table app.content_notices (user_id uuid not null, key text not null, created_at timestamptz not null default now(), primary key (user_id, key));

---------------------------------------------------------------- who
create function app.content_role() returns text language sql stable security definer set search_path = '' as
$$ select case when not app.is_active_user() then null when app.is_admin() then 'final' when app.my_role() = 'manager' then 'production' else 'creator' end $$;
create function app.content_reviewer() returns boolean language sql stable security definer set search_path = '' as $$ select coalesce(app.content_role() in ('final','production'), false) $$;
create function app.can_see_content(p uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select app.content_reviewer() or (app.is_active_user() and exists (select 1 from public.content_items where id = p and owner_id = auth.uid())) $$;
create function app.owns_content(p uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select app.is_active_user() and exists (select 1 from public.content_items where id = p and owner_id = auth.uid()) $$;
-- Files: the owner sees her own; reviewers only what was submitted.
create function app.can_open_content_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.content_media m where m.path = p_name and m.status <> 'removed' and (app.owns_content(m.item_id) or (m.submitted and app.content_reviewer())))
$$;
create function app.can_add_content_file(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.content_media m where m.path = p_name and m.status = 'uploading' and app.owns_content(m.item_id))
$$;

do $$ declare t text; begin
  foreach t in array array['content_items','content_drafts','content_media','content_versions','content_checks','content_comments','content_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy "see content" on public.content_items for select to authenticated using (app.content_reviewer() or (app.is_active_user() and owner_id = auth.uid()));
create policy "own draft only" on public.content_drafts for select to authenticated using (app.owns_content(item_id));
create policy "see files" on public.content_media for select to authenticated using (app.owns_content(item_id) or (submitted and app.content_reviewer()));
create policy "see versions" on public.content_versions for select to authenticated using (app.can_see_content(item_id));
create policy "see checks" on public.content_checks for select to authenticated using (app.can_see_content(item_id));
create policy "see comments" on public.content_comments for select to authenticated using (app.can_see_content(item_id));
create policy "see events" on public.content_events for select to authenticated using (app.can_see_content(item_id));

---------------------------------------------------------------- helpers
create function app.content_fail(p text, p_hint text default null) returns void language plpgsql set search_path = '' as
$$ begin raise exception '%', p using errcode = 'P0001', hint = coalesce(p_hint, ''); end $$;
create function app.content_deny() returns void language plpgsql set search_path = '' as $$ begin raise exception 'You cannot do this on this content.' using errcode = '42501'; end $$;
-- Same person, same event: told once, even after a retry or after the notification was cleared.
create function app.content_tell(p_user uuid, p_key text, p_title text, p_body text, p_link text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user is not distinct from auth.uid() then return; end if;
  insert into app.content_notices (user_id, key) values (p_user, p_key) on conflict do nothing;
  if found then perform app.notify(p_user, 'content', p_title, p_body, p_link, false); end if;
end $$;
create function app.content_tell_reviewers(p_role text, p_key text, p_title text, p_body text, p_link text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid; begin
  for u in select id from public.users where is_active and removed_at is null and not is_sample and ((role = 'admin' and p_role in ('all','final')) or (role = 'manager' and p_role in ('all','production'))) loop
    perform app.content_tell(u, p_key, p_title, p_body, p_link); end loop; end $$;
create function app.content_log(p_item uuid, p_n int, p_kind text, p_detail text default null) returns void language sql security definer set search_path = '' as
$$ insert into public.content_events (item_id, n, kind, detail, actor_id, actor_name) values (p_item, p_n, p_kind, p_detail, auth.uid(), app.actor_name()) on conflict do nothing $$;
create function app.content_when(t timestamptz) returns text language sql stable set search_path = '' as $$ select to_char(t at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') $$;

---------------------------------------------------------------- the linked task
alter table public.tasks add column content_id uuid references public.content_items on delete cascade;
create unique index tasks_content_idx on public.tasks (content_id) where content_id is not null;
create function app.content_to_task() returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.task_status := (case new.status when 'assigned' then 'todo' when 'in_progress' then 'in_progress' when 'changes_requested' then 'in_progress'
  when 'submitted' then 'submitted' when 'production_approved' then 'submitted' when 'cancelled' then 'cancelled' else 'completed' end)::public.task_status; v_was text := coalesce(current_setting('crm.content', true), '');
begin
  perform set_config('crm.content', '1', true);
  if tg_op = 'INSERT' then
    insert into public.tasks (title, description, type, assignee_id, assigner_id, priority, due_at, status, content_id)
    values (left(case new.format when 'static' then 'Post' else initcap(new.format) end || ': ' || new.title, 200), 'Open it in Content Studio to see the brief and work on it.', 'Content', new.owner_id, new.assigner_id, new.priority, new.due_at, s, new.id);
  else
    update public.tasks set title = left(case new.format when 'static' then 'Post' else initcap(new.format) end || ': ' || new.title, 200), assignee_id = new.owner_id, priority = new.priority, due_at = new.due_at, status = s,
      completed_at = case when s = 'completed' then coalesce(completed_at, now()) end, updated_at = now()
    where content_id = new.id and (title, assignee_id, priority, due_at, status) is distinct from (left(case new.format when 'static' then 'Post' else initcap(new.format) end || ': ' || new.title, 200), new.owner_id, new.priority, new.due_at, s);
  end if;
  perform set_config('crm.content', v_was, true);
  return null;
end $$;
create trigger content_to_task after insert or update on public.content_items for each row execute function app.content_to_task();
-- The task copy cannot drift: its status and deadline change only through Content Studio.
create function app.task_is_content() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.content_id is null or current_setting('crm.content', true) = '1' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.content_items where id = old.content_id) then return old; end if;
    if old.is_sample then perform set_config('crm.content', '1', true); delete from public.content_items where id = old.content_id; perform set_config('crm.content', '', true); return null; end if;
    raise exception 'This is linked to Content Studio. Cancel or delete it there.' using errcode = 'P0001';
  end if;
  if new.assignee_id <> old.assignee_id and (new.status, new.due_at, new.title, new.priority) is not distinct from (old.status, old.due_at, old.title, old.priority) then -- a person left: their work moves on
    perform set_config('crm.content', '1', true); update public.content_items set owner_id = new.assignee_id, updated_at = now() where id = old.content_id; perform set_config('crm.content', '', true); return new; end if;
  if (new.status, new.due_at, new.title, new.priority, new.assignee_id, new.progress_percent) is distinct from (old.status, old.due_at, old.title, old.priority, old.assignee_id, old.progress_percent) then
    raise exception 'This is linked to Content Studio. Open it there to change it.' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger a_task_is_content before update or delete on public.tasks for each row execute function app.task_is_content();

---------------------------------------------------------------- briefs
create function app.content_brief(p jsonb, p_old public.content_items) returns public.content_items language plpgsql stable security definer set search_path = '' as $$
declare i public.content_items := p_old; l text; ls text[] := '{}'; begin
  if p ? 'title' then i.title := btrim(p->>'title'); end if;
  if char_length(coalesce(i.title, '')) < 3 then perform app.content_fail('Write the topic.', 'title'); end if;
  if char_length(i.title) > 160 then perform app.content_fail('Keep the topic under 160 letters.', 'title'); end if;
  if p ? 'format' then i.format := p->>'format'; end if;
  if coalesce(i.format, '') not in ('reel','carousel','static','story') then perform app.content_fail('Choose the content type.', 'format'); end if;
  if p ? 'platform' then i.platform := p->>'platform'; end if;
  if coalesce(i.platform, '') not in ('Instagram','LinkedIn','YouTube','Facebook','WhatsApp','Other') then perform app.content_fail('Choose the platform.', 'platform'); end if;
  if p ? 'audience' then i.audience := nullif(left(btrim(p->>'audience'), 300), ''); end if;
  if p ? 'takeaway' then i.takeaway := nullif(left(btrim(p->>'takeaway'), 600), ''); end if;
  if p ? 'angle' then i.angle := nullif(left(btrim(p->>'angle'), 2000), ''); end if;
  if p ? 'cta' then i.cta := nullif(left(btrim(p->>'cta'), 200), ''); end if;
  if p ? 'course' then i.course := nullif(left(btrim(p->>'course'), 80), ''); end if;
  if p ? 'campaign' then i.campaign := nullif(left(btrim(p->>'campaign'), 80), ''); end if;
  if p ? 'priority' then i.priority := coalesce(nullif(p->>'priority', ''), 'normal'); end if;
  if i.priority not in ('urgent','high','normal','low') then perform app.content_fail('Choose the priority.', 'priority'); end if;
  if p ? 'due_at' then i.due_at := nullif(p->>'due_at', '')::timestamptz; end if;
  if i.due_at is null then perform app.content_fail('Set the deadline.', 'due_at'); end if;
  if p ? 'publish_at' then i.publish_at := nullif(p->>'publish_at', '')::timestamptz; end if;
  if p ? 'owner_id' then i.owner_id := nullif(p->>'owner_id', '')::uuid; end if;
  if not exists (select 1 from public.users where id = i.owner_id and is_active and removed_at is null and role = 'caller') then perform app.content_fail('Choose a team member to make it.', 'owner_id'); end if;
  if p ? 'links' then
    for l in select btrim(x) from jsonb_array_elements_text(p->'links') x loop
      if l = '' then continue; end if;
      if l !~* '^https?://[^\s]+$' or char_length(l) > 600 then perform app.content_fail('Links must start with https://', 'links'); end if;
      ls := ls || l; end loop;
    if cardinality(ls) > 10 then perform app.content_fail('Add up to 10 links.', 'links'); end if;
    i.links := ls;
  end if;
  return i;
end $$;
-- p.id is made by the browser, so a double tap cannot create two topics.
create function public.content_assign(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.content_items; v uuid := (p->>'id')::uuid; begin
  if not app.content_reviewer() then perform app.content_deny(); end if;
  if v is null then perform app.content_fail('Try again.'); end if;
  if exists (select 1 from public.content_items where id = v) then return v; end if;
  i.id := v; i.priority := 'normal'; i.links := '{}'; i := app.content_brief(p, i);
  insert into public.content_items (id, title, format, platform, audience, takeaway, angle, cta, links, course, campaign, priority, due_at, publish_at, owner_id, assigner_id, is_sample)
  values (v, i.title, i.format, i.platform, i.audience, i.takeaway, i.angle, i.cta, i.links, i.course, i.campaign, i.priority, i.due_at, i.publish_at, i.owner_id, auth.uid(), i.title ilike '%[sample]%') on conflict (id) do nothing;
  if not found then return v; end if;
  insert into public.content_drafts (item_id, fields) values (v, jsonb_strip_nulls(jsonb_build_object('cta', i.cta)));
  perform app.content_log(v, null, 'assigned', 'Deadline ' || app.content_when(i.due_at));
  perform app.content_tell(i.owner_id, 'assigned:' || v, 'New ' || case i.format when 'static' then 'post' else i.format end || ' for you: ' || i.title, 'From ' || app.actor_name() || '. Deadline ' || app.content_when(i.due_at), '/content/' || v);
  return v;
end $$;
create function public.content_brief_save(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare o public.content_items; i public.content_items; begin
  if not app.content_reviewer() then perform app.content_deny(); end if;
  select * into o from public.content_items where id = p_id for update;
  if o.id is null then perform app.content_fail('Content not found.'); end if;
  if o.status in ('published','cancelled') then perform app.content_fail('This is closed. The brief cannot change any more.'); end if;
  i := app.content_brief(p, o);
  if i.format <> o.format and o.current_version > 0 then perform app.content_fail('The type cannot change after a version was submitted. Assign a new topic instead.', 'format'); end if;
  if i.owner_id <> o.owner_id and o.current_version > 0 and o.status not in ('assigned','in_progress','changes_requested') then perform app.content_fail('Request changes first, then give it to someone else.', 'owner_id'); end if;
  update public.content_items set title = i.title, format = i.format, platform = i.platform, audience = i.audience, takeaway = i.takeaway, angle = i.angle, cta = i.cta, links = i.links, course = i.course, campaign = i.campaign,
    priority = i.priority, due_at = i.due_at, publish_at = i.publish_at, owner_id = i.owner_id, updated_at = now() where id = p_id;
  if i.due_at <> o.due_at then
    perform app.content_log(p_id, null, 'deadline', app.content_when(o.due_at) || ' → ' || app.content_when(i.due_at));
    if i.owner_id = o.owner_id then perform app.content_tell(i.owner_id, 'due:' || p_id || ':' || extract(epoch from i.due_at), 'Deadline changed: ' || i.title, 'Now ' || app.content_when(i.due_at), '/content/' || p_id); end if;
  end if;
  if i.owner_id <> o.owner_id then
    perform app.content_log(p_id, null, 'reassigned', app.uname(o.owner_id) || ' → ' || app.uname(i.owner_id));
    perform app.content_tell(i.owner_id, 'assigned:' || p_id || ':' || gen_random_uuid(), 'Now yours: ' || i.title, 'From ' || app.actor_name() || '. Deadline ' || app.content_when(i.due_at), '/content/' || p_id);
  end if;
  if (o.title, o.audience, o.takeaway, o.angle, o.cta, o.links, o.platform, o.format, o.course, o.campaign) is distinct from (i.title, i.audience, i.takeaway, i.angle, i.cta, i.links, i.platform, i.format, i.course, i.campaign) then perform app.content_log(p_id, null, 'brief', 'Brief changed'); end if;
end $$;
create function public.content_cancel(p_id uuid, p_why text default null) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; begin
  if not app.content_reviewer() then perform app.content_deny(); end if;
  select * into i from public.content_items where id = p_id for update;
  if i.id is null then perform app.content_fail('Content not found.'); end if;
  if i.status = 'cancelled' then return; end if;
  if i.status = 'published' then perform app.content_fail('It is already published.'); end if;
  update public.content_items set status = 'cancelled', updated_at = now() where id = p_id;
  perform app.content_log(p_id, nullif(i.current_version, 0), 'cancelled', nullif(left(btrim(p_why), 300), ''));
  perform app.content_tell(i.owner_id, 'cancelled:' || p_id, 'Topic cancelled: ' || i.title, nullif(left(btrim(p_why), 200), ''), '/content/' || p_id);
end $$;
create function public.content_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v text := (select title from public.content_items where id = p_id); begin
  perform app.require_admin();
  if v is null then perform app.content_fail('Content not found.'); end if;
  perform set_config('crm.content', '1', true); delete from public.content_items where id = p_id; perform set_config('crm.content', '', true);
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name) values (auth.uid(), app.actor_name(), 'content_deleted', 'content', p_id::text, v);
end $$;

---------------------------------------------------------------- the owner's draft
create function app.content_draft_lock(p_id uuid) returns public.content_items language plpgsql security definer set search_path = '' as $$
declare i public.content_items; begin
  select * into i from public.content_items where id = p_id for update;
  if i.id is null or i.owner_id <> auth.uid() or not app.is_active_user() then perform app.content_deny(); end if;
  if i.status in ('published','cancelled') then perform app.content_fail(case i.status when 'published' then 'This is already published.' else 'This topic was cancelled.' end); end if;
  return i; end $$;
create function app.content_begun(p public.content_items) returns void language sql security definer set search_path = '' as
$$ update public.content_items set status = 'in_progress', updated_at = now() where id = p.id and status = 'assigned' $$;
create function app.content_fields(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare r jsonb := '{}'; k text; x jsonb; tags text[] := '{}'; t text; s jsonb := '[]'; begin
  foreach k in array array['hook','script','ending','design','caption','cta','note','visual'] loop r := r || jsonb_build_object(k, left(coalesce(p->>k, ''), case k when 'script' then 8000 when 'design' then 8000 when 'caption' then 2200 when 'note' then 2000 when 'cta' then 200 when 'visual' then 80 else 600 end)); end loop;
  foreach k in array array['cta_url','project_url'] loop r := r || jsonb_build_object(k, left(btrim(coalesce(p->>k, '')), 600)); end loop;
  for t in select x2 from (select regexp_replace(y, '[^[:alnum:]_\u0900-\u097F]', '', 'g') x2, o from jsonb_array_elements_text(case when jsonb_typeof(p->'hashtags') = 'array' then p->'hashtags' else '[]' end) with ordinality q(y, o)) z where x2 <> '' order by o loop
    if not exists (select 1 from unnest(tags) e where lower(e) = lower(t)) and cardinality(tags) < 30 then tags := tags || left(t, 60); end if; end loop;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(p->'sources') = 'array' then p->'sources' else '[]' end) limit 15 loop
    if coalesce(btrim(x->>'claim'), '') || coalesce(btrim(x->>'reference'), '') || coalesce(btrim(x->>'credit'), '') <> '' then
      s := s || jsonb_build_object('claim', left(btrim(coalesce(x->>'claim', '')), 400), 'reference', left(btrim(coalesce(x->>'reference', '')), 800), 'credit', left(btrim(coalesce(x->>'credit', '')), 40)); end if; end loop;
  return r || jsonb_build_object('hashtags', to_jsonb(tags), 'sources', s, 'no_facts', coalesce((p->>'no_facts')::boolean, false));
end $$;
-- p_rev = the draft the browser started from. An older tab cannot wipe newer writing.
create function public.content_draft_save(p_id uuid, p_rev int, p_fields jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare i public.content_items; d public.content_drafts; f jsonb := app.content_fields(p_fields); begin
  i := app.content_draft_lock(p_id);
  insert into public.content_drafts (item_id) values (p_id) on conflict do nothing;
  select * into d from public.content_drafts where item_id = p_id;
  if d.fields = f then return d.rev; end if;
  if d.rev <> p_rev then perform app.content_fail('A newer draft was saved in another tab or phone. Copy what you need from here, then reload this page.', 'rev'); end if;
  update public.content_drafts set fields = f, rev = rev + 1, saved_at = now() where item_id = p_id returning * into d;
  perform app.content_begun(i);
  return d.rev;
end $$;

---------------------------------------------------------------- files (50 MB each is the free storage limit; 1 GB in all, shared)
create function app.storage_used() returns bigint language plpgsql stable security definer set search_path = '' as $$
declare n bigint; begin
  begin select coalesce(sum((metadata->>'size')::bigint), 0) into n from storage.objects; exception when others then n := 0; end;
  return n; end $$;
create function public.content_storage() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin if not app.content_reviewer() then perform app.content_deny(); end if;
  return jsonb_build_object('used', app.storage_used(), 'content', (select coalesce(sum(bytes), 0) from public.content_media where status = 'ready'), 'cap', 1000000000,
    'old', (select coalesce(sum(m.bytes), 0) from public.content_media m join public.content_items i on i.id = m.item_id where m.status = 'ready' and i.status in ('published','cancelled') and not app.content_media_live(m.id))); end $$;
-- A file is still needed while the item is open, or when it is in the published version.
create function app.content_media_live(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.content_media m join public.content_items i on i.id = m.item_id where m.id = p and (i.status not in ('published','cancelled')
    or exists (select 1 from public.content_versions v where v.item_id = i.id and v.n = i.published_version and (p = any(v.media) or v.cover = p)))) $$;
create function public.content_media_begin(p_id uuid, p_kind text, p_name text, p_mime text, p_bytes bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.content_items; m public.content_media; ext text; v uuid := gen_random_uuid(); begin
  i := app.content_draft_lock(p_id);
  if p_kind not in ('video','image','cover') or (p_kind = 'video' and i.format not in ('reel','story')) or (p_kind = 'image' and i.format = 'reel') then perform app.content_fail('This type of file does not fit this content.', 'file'); end if;
  ext := case when p_kind = 'video' then case p_mime when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' end else case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end end;
  if ext is null then perform app.content_fail(case when p_kind = 'video' then 'Use an MP4, MOV or WebM video.' else 'Use a JPG, PNG or WebP image.' end, 'file'); end if;
  if coalesce(p_bytes, 0) < 1 then perform app.content_fail('This file is empty.', 'file'); end if;
  if p_bytes > (case when p_kind = 'video' then 52428800 else 10485760 end) then perform app.content_fail(case when p_kind = 'video' then 'This video is over 50 MB. Export it again at 1080 × 1920 with a lower bitrate (about 8 Mbps).' else 'This image is over 10 MB. Export it smaller.' end, 'file'); end if;
  -- The same file again: continue the unfinished upload.
  select * into m from public.content_media where item_id = p_id and kind = p_kind and name = left(p_name, 200) and bytes = p_bytes and mime = p_mime and status = 'uploading' and created_at > now() - interval '20 hours' limit 1;
  if m.id is not null then return jsonb_build_object('id', m.id, 'path', m.path); end if;
  if (select count(*) from public.content_media where item_id = p_id and kind = 'image' and in_draft and status = 'ready') >= 20 and p_kind = 'image' then perform app.content_fail('Up to 20 images.', 'file'); end if;
  if app.storage_used() + p_bytes > 1000000000 then perform app.content_fail('The free storage (1 GB) is full. Ask Abhigyan to free space in Content Studio → Library.', 'file'); end if;
  insert into public.content_media (id, item_id, kind, path, name, mime, bytes, uploaded_by, in_draft, pos)
    values (v, p_id, p_kind, p_id || '/' || v || '.' || ext, left(p_name, 200), p_mime, p_bytes, auth.uid(), false, (select coalesce(max(pos), 0) + 1 from public.content_media where item_id = p_id)) returning * into m;
  return jsonb_build_object('id', m.id, 'path', m.path);
end $$;
-- Counts only when storage really has the whole file.
create function public.content_media_done(p_media uuid, p_width int, p_height int, p_seconds numeric) returns text language plpgsql security definer set search_path = '' as $$
declare m public.content_media; i public.content_items; sz bigint; begin
  select * into m from public.content_media where id = p_media; if m.id is null then perform app.content_deny(); end if;
  i := app.content_draft_lock(m.item_id);
  if m.status = 'ready' then return null; end if;
  select (metadata->>'size')::bigint into sz from storage.objects where bucket_id = 'content' and name = m.path;
  if sz is null then perform app.content_fail('The upload is not complete yet. Tap Try again.', 'file'); end if;
  if sz <> m.bytes then delete from public.content_media where id = p_media; return 'The file did not arrive correctly. Tap Try again to send it once more.'; end if; -- damaged: start clean next time
  if m.kind in ('video','cover') then perform app.content_media_out(x.id) from public.content_media x where x.item_id = m.item_id and x.kind = m.kind and x.in_draft and x.id <> m.id; end if;
  update public.content_media set status = 'ready', in_draft = true, width = nullif(greatest(coalesce(p_width, 0), 0), 0), height = nullif(greatest(coalesce(p_height, 0), 0), 0), seconds = case when p_seconds between 0.1 and 7200 then round(p_seconds, 1) end where id = p_media;
  perform app.content_begun(i);
  return null;
end $$;
create function app.content_media_out(p uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.content_media set in_draft = false where id = p;
  delete from public.content_media where id = p and not submitted; -- a file of a submitted version stays with that version
end $$;
create function public.content_media_remove(p_media uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := (select item_id from public.content_media where id = p_media); begin if v is null then return; end if; perform app.content_draft_lock(v); perform app.content_media_out(p_media); end $$;
create function public.content_media_order(p_id uuid, p_ids uuid[]) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.content_draft_lock(p_id); update public.content_media m set pos = o.o from unnest(p_ids) with ordinality o(id, o) where m.id = o.id and m.item_id = p_id and m.in_draft; end $$;

---------------------------------------------------------------- submit
-- What still needs correcting. Also used by the screen, so both always agree.
create function app.content_problems(i public.content_items, f jsonb) returns text[] language plpgsql stable security definer set search_path = '' as $$
declare p text[] := '{}'; v public.content_media; n int; x jsonb; r numeric; begin
  select * into v from public.content_media where item_id = i.id and kind = 'video' and in_draft and status = 'ready' limit 1;
  select count(*) into n from public.content_media where item_id = i.id and kind = 'image' and in_draft and status = 'ready';
  if i.format = 'reel' and v.id is null then p := p || 'Upload the reel video.'::text;
  elsif i.format = 'story' and v.id is null and n = 0 then p := p || 'Upload the story image or video.'::text;
  elsif i.format = 'carousel' and n < 2 then p := p || 'Upload at least 2 slides.'::text;
  elsif i.format = 'static' and n < 1 then p := p || 'Upload the post image.'::text; end if;
  if i.format in ('reel','story') and v.id is not null then
    if v.width is null or v.height is null then p := p || 'The browser could not read this video. Export it as MP4 (H.264) and upload again.'::text;
    else r := v.width::numeric / v.height; if r < 0.55 or r > 0.575 then p := p || ('The video is ' || v.width || ' × ' || v.height || '. It must be vertical 9:16, best 1080 × 1920. Export it again.'); end if; end if;
  end if;
  if i.format = 'reel' and btrim(coalesce(f->>'hook', '')) = '' then p := p || 'Write the hook.'::text; end if;
  if i.format = 'reel' and btrim(coalesce(f->>'script', '')) = '' then p := p || 'Write the script or voiceover text.'::text; end if;
  if i.format = 'reel' and btrim(coalesce(f->>'ending', '')) = '' then p := p || 'Write the ending.'::text; end if;
  if i.format <> 'story' and btrim(coalesce(f->>'caption', '')) = '' then p := p || 'Write the post caption (the text under the post).'::text; end if;
  if btrim(coalesce(f->>'cta', '')) = '' then p := p || 'Write one CTA.'::text; end if;
  if coalesce(f->>'cta_url', '') <> '' and f->>'cta_url' !~* '^https?://[^\s]+$' then p := p || 'The CTA link must start with https://'::text; end if;
  if coalesce(f->>'project_url', '') <> '' and f->>'project_url' !~* '^https?://[^\s]+$' then p := p || 'The project link must start with https://'::text; end if;
  if jsonb_array_length(coalesce(f->'sources', '[]')) = 0 and not coalesce((f->>'no_facts')::boolean, false) then p := p || 'Add a source for every fact or figure, or tick “No facts or figures used”.'::text; end if;
  for x in select * from jsonb_array_elements(coalesce(f->'sources', '[]')) loop
    if x->>'claim' = '' or x->>'reference' = '' then p := p || 'Each source needs the fact and its full reference.'::text; exit; end if; end loop;
  for x in select * from jsonb_array_elements(coalesce(f->'sources', '[]')) loop
    if x->>'credit' = '' or cardinality(regexp_split_to_array(x->>'credit', '\s+')) > 2 then p := p || 'The on-screen credit must be one or two words, for example RBI.'::text; exit; end if; end loop;
  return p;
end $$;
create function public.content_check_draft(p_id uuid) returns text[] language plpgsql stable security definer set search_path = '' as $$
declare i public.content_items; begin
  select * into i from public.content_items where id = p_id; if i.id is null or i.owner_id <> auth.uid() then perform app.content_deny(); end if;
  return app.content_problems(i, coalesce((select fields from public.content_drafts where item_id = p_id), '{}')); end $$;
-- p_base = the version the browser saw. A retry of the same submission returns the version it already made.
create function public.content_submit(p_id uuid, p_base int, p_rev int) returns int language plpgsql security definer set search_path = '' as $$
declare i public.content_items; d public.content_drafts; bad text[]; ids uuid[]; cov uuid; fp text; v int; who text; begin
  i := app.content_draft_lock(p_id);
  select * into d from public.content_drafts where item_id = p_id;
  select coalesce(array_agg(id order by pos, created_at), '{}') into ids from public.content_media where item_id = p_id and kind <> 'cover' and in_draft and status = 'ready';
  select id into cov from public.content_media where item_id = p_id and kind = 'cover' and in_draft and status = 'ready' limit 1;
  fp := encode(extensions.digest(coalesce(d.fields, '{}')::text || ids::text || coalesce(cov::text, ''), 'sha256'), 'hex');
  if i.current_version > 0 and fp = (select fingerprint from public.content_versions where item_id = p_id and n = i.current_version) then
    if p_base = i.current_version - 1 then return i.current_version; end if;
    perform app.content_fail('Nothing changed since version ' || i.current_version || '.'); end if;
  if p_base <> i.current_version then perform app.content_fail('Version ' || i.current_version || ' was already submitted. Reload the page.', 'rev'); end if;
  if d.rev is distinct from p_rev then perform app.content_fail('A newer draft was saved in another tab or phone. Reload this page.', 'rev'); end if;
  bad := app.content_problems(i, coalesce(d.fields, '{}'));
  if cardinality(bad) > 0 then perform app.content_fail(array_to_string(bad, E'\n'), 'problems'); end if;
  v := i.current_version + 1; who := split_part(app.actor_name(), ' ', 1);
  insert into public.content_versions (item_id, n, fields, media, cover, fingerprint, submitted_by) values (p_id, v, d.fields, ids, cov, fp, auth.uid());
  update public.content_media set submitted = true where id = any(ids) or id = cov;
  update public.content_items set status = 'submitted', current_version = v, hook = nullif(btrim(d.fields->>'hook'), ''), visual = nullif(btrim(d.fields->>'visual'), ''), updated_at = now() where id = p_id;
  perform app.content_log(p_id, v, 'submitted');
  perform app.content_tell_reviewers('all', 'submitted:' || p_id || ':' || v, case when v = 1 then who || ' submitted: ' else who || ' submitted version ' || v || ': ' end || i.title, 'Watch it and check the caption, CTA and sources.', '/content/' || p_id || '?v=' || v);
  return v;
end $$;

---------------------------------------------------------------- review
create function app.content_review_lock(p_id uuid, p_n int) returns public.content_items language plpgsql security definer set search_path = '' as $$
declare i public.content_items; begin
  if not app.content_reviewer() then perform app.content_deny(); end if;
  select * into i from public.content_items where id = p_id for update;
  if i.id is null then perform app.content_fail('Content not found.'); end if;
  if i.owner_id = auth.uid() then perform app.content_fail('You cannot review your own content.'); end if;
  if i.status in ('published','cancelled') then perform app.content_fail(case i.status when 'published' then 'This is already published.' else 'This topic was cancelled.' end); end if;
  if p_n is distinct from i.current_version then perform app.content_fail('Version ' || i.current_version || ' is the latest now. Reload and review that one.', 'stale'); end if;
  return i; end $$;
-- p_key is made by the browser: a retry never posts the comment twice.
create function public.content_comment(p_key uuid, p_id uuid, p_n int, p_field text, p_at numeric, p_body text, p_must boolean default false, p_parent uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; par public.content_comments; lk text; begin
  if not app.can_see_content(p_id) then perform app.content_deny(); end if;
  if exists (select 1 from public.content_comments where id = p_key) then return; end if;
  select * into i from public.content_items where id = p_id for share;
  if not exists (select 1 from public.content_versions where item_id = p_id and n = p_n) then perform app.content_fail('Version not found.'); end if;
  if nullif(btrim(p_body), '') is null then perform app.content_fail('Write the comment.', 'body'); end if;
  if p_parent is not null then select * into par from public.content_comments where id = p_parent and item_id = p_id; if par.id is null then perform app.content_fail('Comment not found.'); end if;
  elsif not app.content_reviewer() then perform app.content_fail('Reply to a comment instead.'); end if;
  if p_must and (p_parent is not null or p_n <> i.current_version) then perform app.content_fail('“Must fix” comments go on the latest version.', 'stale'); end if;
  insert into public.content_comments (id, item_id, n, parent_id, author_id, author_name, field, at_seconds, body, must_fix)
    values (p_key, p_id, coalesce(par.n, p_n), p_parent, auth.uid(), app.actor_name(), coalesce(par.field, p_field, 'general'), case when par.id is null then round(p_at, 1) end, left(btrim(p_body), 2000), coalesce(p_must, false));
  lk := '/content/' || p_id || '?v=' || coalesce(par.n, p_n) || '&tab=feedback';
  -- Optional comments: one line per person, version and hour. Must-fix comments wait for “Request changes”, which sends one clear notice.
  if app.content_reviewer() then if not coalesce(p_must, false) then perform app.content_tell(i.owner_id, 'comment:' || p_id || ':' || p_n || ':' || auth.uid() || ':' || to_char(now(), 'YYYYMMDDHH24'), split_part(app.actor_name(), ' ', 1) || ' commented on ' || i.title, left(btrim(p_body), 140), lk); end if;
  else perform app.content_tell(par.author_id, 'reply:' || p_id || ':' || p_n || ':' || to_char(now(), 'YYYYMMDDHH24'), split_part(app.actor_name(), ' ', 1) || ' replied on ' || i.title, left(btrim(p_body), 140), lk); end if;
end $$;
create function public.content_comment_set(p_comment uuid, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare c public.content_comments; i public.content_items; begin
  select * into c from public.content_comments where id = p_comment; if c.id is null or not app.can_see_content(c.item_id) then perform app.content_deny(); end if;
  select * into i from public.content_items where id = c.item_id for update;
  if p ? 'fixed' then
    if i.owner_id <> auth.uid() and not app.content_reviewer() then perform app.content_deny(); end if;
    update public.content_comments set fixed_at = case when (p->>'fixed')::boolean then coalesce(fixed_at, now()) end where id = p_comment; end if;
  if p ? 'must_fix' then -- only the writer, and only before changes were requested on that version
    if c.author_id <> auth.uid() or c.parent_id is not null then perform app.content_deny(); end if;
    if c.n <> i.current_version or i.status not in ('submitted','production_approved') then perform app.content_fail('This version is already closed.', 'stale'); end if;
    update public.content_comments set must_fix = (p->>'must_fix')::boolean where id = p_comment; end if;
end $$;
create function public.content_check_set(p_id uuid, p_n int, p_key text, p_value text) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; begin
  i := app.content_review_lock(p_id, p_n);
  if i.status not in ('submitted','production_approved') then perform app.content_fail('This version is already closed.', 'stale'); end if;
  if p_value = 'na' and p_key <> 'credits' then perform app.content_fail('Choose Yes or No.'); end if;
  insert into public.content_checks (item_id, n, key, value, checked_by) values (p_id, p_n, p_key, p_value, auth.uid())
    on conflict (item_id, n, key) do update set value = excluded.value, checked_by = excluded.checked_by, checked_at = now();
end $$;
create function public.content_request_changes(p_id uuid, p_n int, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; must int; opt int; who text := split_part(app.actor_name(), ' ', 1); begin
  i := app.content_review_lock(p_id, p_n);
  if i.status = 'changes_requested' then return; end if; -- the other reviewer, or a second tap: already asked, her comments are on the version
  select count(*) filter (where must_fix), count(*) filter (where not must_fix) into must, opt from public.content_comments where item_id = p_id and n = p_n and parent_id is null and author_id <> i.owner_id;
  if must = 0 then perform app.content_fail('Add at least one “Must fix” comment, so ' || split_part(app.uname(i.owner_id), ' ', 1) || ' knows what to change.', 'must'); end if;
  update public.content_versions set changes_by = auth.uid(), changes_at = now(), changes_note = nullif(left(btrim(p_note), 500), '') where item_id = p_id and n = p_n;
  update public.content_items set status = 'changes_requested', updated_at = now() where id = p_id;
  perform app.content_log(p_id, p_n, 'changes_requested', must || ' must fix' || case when opt > 0 then ', ' || opt || ' optional' else '' end);
  perform app.content_tell(i.owner_id, 'changes:' || p_id || ':' || p_n, who || ' asked for changes: ' || i.title, must || ' to fix' || case when opt > 0 then ', ' || opt || ' optional' else '' end || ' on version ' || p_n, '/content/' || p_id || '?v=' || p_n || '&tab=feedback');
  perform app.content_tell_reviewers('all', 'changes:' || p_id || ':' || p_n, who || ' asked for changes: ' || i.title, 'Version ' || p_n || '. No action from you.', '/content/' || p_id || '?v=' || p_n || '&tab=feedback');
end $$;
create function public.content_approve(p_id uuid, p_n int, p_stage text) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; v public.content_versions; who text := split_part(app.actor_name(), ' ', 1); lk text := '/content/' || p_id || '?v=' || p_n; k text; begin
  if (p_stage = 'production' and app.content_role() is distinct from 'production') or (p_stage = 'final' and app.content_role() is distinct from 'final') or p_stage not in ('production','final') then perform app.content_deny(); end if;
  i := app.content_review_lock(p_id, p_n);
  select * into v from public.content_versions where item_id = p_id and n = p_n;
  if (p_stage = 'production' and v.production_at is not null and i.status <> 'changes_requested') or (p_stage = 'final' and v.final_at is not null and i.status <> 'changes_requested') then return; end if; -- second tap
  if i.status = 'changes_requested' then perform app.content_fail(split_part(app.uname(v.changes_by), ' ', 1) || ' asked for changes on this version. Wait for the next one.', 'stale'); end if;
  if p_stage = 'final' and i.status <> 'production_approved' then perform app.content_fail('Production approval comes first.', 'stage'); end if;
  if exists (select 1 from public.content_comments where item_id = p_id and n = p_n and must_fix) then perform app.content_fail('This version has a “Must fix” comment. Request changes, or mark that comment optional.', 'must'); end if;
  if p_stage = 'production' and i.format = 'reel' then
    if (select count(*) from public.content_checks where item_id = p_id and n = p_n) < 5 then perform app.content_fail('Finish the reel checklist first.', 'checks'); end if;
    if exists (select 1 from public.content_checks where item_id = p_id and n = p_n and value = 'no') then perform app.content_fail('A checklist item says No. Request changes instead.', 'checks'); end if;
  end if;
  if p_stage = 'production' then
    update public.content_versions set production_by = auth.uid(), production_at = now() where item_id = p_id and n = p_n;
    update public.content_items set status = 'production_approved', updated_at = now() where id = p_id;
    perform app.content_log(p_id, p_n, 'production_approved');
    perform app.content_tell(i.owner_id, 'prod:' || p_id || ':' || p_n, who || ' approved production: ' || i.title, 'Final approval is next.', lk);
    perform app.content_tell_reviewers('final', 'prod:' || p_id || ':' || p_n, 'Ready for your final approval: ' || i.title, 'Version ' || p_n || ', production approved by ' || who, lk);
  else
    update public.content_versions set final_by = auth.uid(), final_at = now() where item_id = p_id and n = p_n;
    update public.content_items set status = 'final_approved', updated_at = now() where id = p_id;
    perform app.content_log(p_id, p_n, 'final_approved');
    perform app.content_tell(i.owner_id, 'final:' || p_id || ':' || p_n, 'Approved: ' || i.title, 'Version ' || p_n || ' can go live.', lk);
    perform app.content_tell_reviewers('production', 'final:' || p_id || ':' || p_n, 'Ready to post: ' || i.title, 'Version ' || p_n || ' has final approval. Set the posting time.', lk);
  end if;
end $$;
create function public.content_schedule(p_id uuid, p_n int, p_at timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; begin
  i := app.content_review_lock(p_id, p_n);
  if i.status not in ('final_approved','scheduled') then perform app.content_fail('Final approval comes first.', 'stage'); end if;
  if p_at is not null and p_at < now() - interval '1 hour' then perform app.content_fail('Choose a time in the future. If it is already live, tap Mark published.', 'publish_at'); end if;
  if i.publish_at is not distinct from p_at and i.status = (case when p_at is null then 'final_approved' else 'scheduled' end) then return; end if;
  update public.content_items set publish_at = p_at, status = case when p_at is null then 'final_approved' else 'scheduled' end, updated_at = now() where id = p_id;
  perform app.content_log(p_id, p_n, 'scheduled', case when p_at is null then 'Posting time removed' else 'To post ' || app.content_when(p_at) end);
end $$;
create function public.content_publish(p_id uuid, p_n int, p_platform text, p_url text, p_at timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; begin
  if not app.content_reviewer() then perform app.content_deny(); end if;
  select * into i from public.content_items where id = p_id for update;
  if i.id is null then perform app.content_fail('Content not found.'); end if;
  if p_n is distinct from i.current_version then perform app.content_fail('Version ' || i.current_version || ' is the latest now. Reload and check it.', 'stale'); end if;
  if i.status not in ('final_approved','scheduled','published') then perform app.content_fail('Final approval comes first.', 'stage'); end if;
  if coalesce(p_platform, '') not in ('Instagram','LinkedIn','YouTube','Facebook','WhatsApp','Other') then perform app.content_fail('Choose the platform.', 'platform'); end if;
  if coalesce(btrim(p_url), '') !~* '^https?://[^\s]+\.[^\s]+$' or char_length(p_url) > 600 then perform app.content_fail('Paste the live link, starting with https://', 'url'); end if;
  if p_at is null or p_at > now() + interval '5 minutes' then perform app.content_fail('Enter when it was actually posted.', 'at'); end if;
  if i.status = 'published' and (i.published_platform, i.published_url, i.published_at) is not distinct from (p_platform, btrim(p_url), p_at) then return; end if;
  update public.content_items set status = 'published', published_platform = p_platform, published_url = btrim(p_url), published_at = p_at, published_version = p_n, published_by = auth.uid(), updated_at = now() where id = p_id;
  perform app.content_log(p_id, p_n, case when i.status = 'published' then 'publish_corrected' else 'published' end, p_platform || ', ' || app.content_when(p_at));
  perform app.content_tell(i.owner_id, 'live:' || p_id, 'Live: ' || i.title, 'Posted on ' || p_platform, '/content/' || p_id);
end $$;

---------------------------------------------------------------- lists
create function public.content_me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r text := app.content_role(); begin
  if r is null then return null; end if;
  if r = 'creator' then
    if not app.in_dept('social') and not exists (select 1 from public.content_items where owner_id = auth.uid()) then return null; end if;
    return jsonb_build_object('role', r, 'todo', (select count(*) from public.content_items where owner_id = auth.uid() and status in ('assigned','changes_requested')));
  end if;
  return jsonb_build_object('role', r, 'todo', (select count(*) from public.content_items where status = case r when 'final' then 'production_approved' else 'submitted' end));
end $$;
-- Who can be given a topic: Members, the social media team first.
create function public.content_makers() returns table (id uuid, full_name text, social boolean) language sql stable security definer set search_path = '' as $$
  select u.id, u.full_name, exists (select 1 from public.user_departments d where d.user_id = u.id and d.department_id = 'social') s from public.users u
  where app.content_reviewer() and u.is_active and u.removed_at is null and u.role = 'caller' and not u.is_sample order by s desc, u.full_name $$;

---------------------------------------------------------------- deleting files: one queue for both private buckets
alter table app.recording_deletes add column bucket text not null default 'recordings';
create function app.content_file_gone() returns trigger language plpgsql security definer set search_path = '' as
$$ begin insert into app.recording_deletes (path, bucket) values (old.path, 'content') on conflict do nothing; return null; end $$;
create trigger content_file_gone after delete on public.content_media for each row when (old.status <> 'removed') execute function app.content_file_gone();
create or replace function public.recording_deletes_next() returns setof text language sql stable security definer set search_path = '' as $$ select path from app.recording_deletes where bucket = 'recordings' order by created_at limit 100 $$;
create function public.file_deletes_next(p_bucket text) returns setof text language sql stable security definer set search_path = '' as $$ select path from app.recording_deletes where bucket = p_bucket order by created_at limit 100 $$;
-- Admin's choice, never automatic: old files of finished posts go; text, comments and approvals stay.
create function public.content_free_space() returns bigint language plpgsql security definer set search_path = '' as $$
declare n bigint := 0; m record; begin
  perform app.require_admin();
  for m in select x.id, x.path, x.bytes from public.content_media x join public.content_items i on i.id = x.item_id where x.status = 'ready' and i.status in ('published','cancelled') and not app.content_media_live(x.id) for update of x loop
    insert into app.recording_deletes (path, bucket) values (m.path, 'content') on conflict do nothing;
    update public.content_media set status = 'removed', in_draft = false where id = m.id; n := n + m.bytes; end loop;
  insert into public.audit_log (actor_id, actor_name, action, entity_type, entity_id, entity_name, changes) values (auth.uid(), app.actor_name(), 'content_files_removed', 'content', 'files', 'Old content files', jsonb_build_object('bytes', n));
  return n; end $$;
-- Meeting audio keeps up to 700 MB, less when content needs the room.
create or replace function app.recordings_clean() returns void language plpgsql security definer set search_path = '' as $$
declare v_url text := replace((select value->>'dispatch_url' from public.app_settings where key = 'whatsapp'), 'wa-dispatch', 'recordings-clean');
begin
  perform app.recordings_sweep(greatest(157286400, least(734003200, 900000000 - (select coalesce(sum(bytes), 0) from public.content_media where status = 'ready')::bigint)));
  delete from public.content_media where status = 'uploading' and created_at < now() - interval '2 days';
  begin insert into app.recording_deletes (path, bucket) select o.name, 'content' from storage.objects o where o.bucket_id = 'content' and o.created_at < now() - interval '3 days' and not exists (select 1 from public.content_media m where m.path = o.name) on conflict do nothing;
  exception when others then raise notice 'storage check skipped: %', sqlerrm; end;
  if v_url like '%recordings-clean' and exists (select 1 from app.recording_deletes) then
    perform net.http_post(url := v_url, body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb);
  end if;
end $$;

---------------------------------------------------------------- reminders
create function app.content_tick() returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; k text; begin
  for i in select * from public.content_items where status in ('assigned','in_progress','changes_requested') and due_at < now() + interval '24 hours' and due_at > now() - interval '3 days' loop
    k := i.id || ':' || extract(epoch from i.due_at);
    if i.due_at > now() then perform app.content_tell(i.owner_id, 'soon:' || k, 'Due ' || app.content_when(i.due_at) || ': ' || i.title, null, '/content/' || i.id);
    else perform app.content_tell(i.owner_id, 'late:' || k, 'Overdue: ' || i.title, 'It was due ' || app.content_when(i.due_at), '/content/' || i.id);
      perform app.content_tell_reviewers('production', 'late:' || k, 'Overdue: ' || i.title, app.uname(i.owner_id) || ' was due ' || app.content_when(i.due_at), '/content/' || i.id); end if; end loop;
  for i in select * from public.content_items where status in ('final_approved','scheduled') and publish_at is not null and publish_at <= now() and publish_at > now() - interval '3 days' loop
    perform app.content_tell_reviewers('all', 'post:' || i.id || ':' || extract(epoch from i.publish_at), 'Time to post: ' || i.title, 'After posting, mark it published with the live link.', '/content/' || i.id); end loop;
end $$;
do $$ begin perform cron.schedule('naukrisala-content-tick', '*/10 * * * *', 'select app.content_tick()');
exception when others then raise notice 'pg_cron not available here: %', sqlerrm; end $$;

---------------------------------------------------------------- rights
do $$ declare f record; begin
  for f in select p.oid::regprocedure::text sig, n.nspname ns, p.proname pn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and (p.proname like 'content\_%' or p.proname = 'file_deletes_next')) or (n.nspname = 'app' and (p.proname like 'content\_%' or p.proname in ('can_see_content','owns_content','can_open_content_file','can_add_content_file','storage_used','task_is_content'))) loop
    execute 'revoke execute on function ' || f.sig || ' from public, anon, authenticated';
    if f.ns = 'public' and f.pn <> 'file_deletes_next' then execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;
grant execute on function app.content_reviewer(), app.can_see_content(uuid), app.owns_content(uuid), app.can_open_content_file(text), app.can_add_content_file(text) to authenticated;
grant execute on function public.file_deletes_next(text) to service_role;

do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('content', 'content', false, 52428800, array['video/mp4','video/quicktime','video/webm','image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
  execute $p$create policy "content: the owner adds her own files" on storage.objects for insert to authenticated with check (bucket_id = 'content' and app.can_add_content_file(name))$p$;
  execute $p$create policy "content: owner, and reviewers after it was submitted" on storage.objects for select to authenticated using (bucket_id = 'content' and app.can_open_content_file(name))$p$;
exception when others then raise notice 'Supabase Storage not set up here (%).', sqlerrm; end $$;
