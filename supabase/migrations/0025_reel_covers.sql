-- Every reel comes with two covers in different styles. Tanisha or Abhigyan chooses the one to post.
-- Reels must be 1080 × 1920 or higher, with hashtags. A bigger original goes in as a link, because the free storage takes 50 MB per file.
-- Does not depend on 0024.

alter table public.content_versions add column covers uuid[] not null default '{}', add column cover_by uuid references public.users, add column cover_at timestamptz;
update public.content_versions set covers = array[cover] where cover is not null;
update public.content_media set pos = 1 where kind = 'cover';

create or replace function app.content_fields(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare r jsonb := '{}'; k text; x jsonb; tags text[] := '{}'; t text; s jsonb := '[]'; begin
  foreach k in array array['hook','script','ending','design','caption','cta','note','visual'] loop r := r || jsonb_build_object(k, left(coalesce(p->>k, ''), case k when 'script' then 8000 when 'design' then 8000 when 'caption' then 2200 when 'note' then 2000 when 'cta' then 200 when 'visual' then 80 else 600 end)); end loop;
  foreach k in array array['cta_url','project_url','master_url'] loop r := r || jsonb_build_object(k, left(btrim(coalesce(p->>k, '')), 600)); end loop;
  for t in select x2 from (select regexp_replace(y, '[^[:alnum:]_\u0900-\u097F]', '', 'g') x2, o from jsonb_array_elements_text(case when jsonb_typeof(p->'hashtags') = 'array' then p->'hashtags' else '[]' end) with ordinality q(y, o)) z where x2 <> '' order by o loop
    if not exists (select 1 from unnest(tags) e where lower(e) = lower(t)) and cardinality(tags) < 30 then tags := tags || left(t, 60); end if; end loop;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(p->'sources') = 'array' then p->'sources' else '[]' end) limit 15 loop
    if coalesce(btrim(x->>'claim'), '') || coalesce(btrim(x->>'reference'), '') || coalesce(btrim(x->>'credit'), '') <> '' then
      s := s || jsonb_build_object('claim', left(btrim(coalesce(x->>'claim', '')), 400), 'reference', left(btrim(coalesce(x->>'reference', '')), 800), 'credit', left(btrim(coalesce(x->>'credit', '')), 40)); end if; end loop;
  return r || jsonb_build_object('hashtags', to_jsonb(tags), 'sources', s, 'no_facts', coalesce((p->>'no_facts')::boolean, false));
end $$;

-- p_slot: cover 1 or cover 2 of a reel.
drop function public.content_media_begin(uuid, text, text, text, bigint);
create function public.content_media_begin(p_id uuid, p_kind text, p_name text, p_mime text, p_bytes bigint, p_slot int default 1) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.content_items; m public.content_media; ext text; v uuid := gen_random_uuid(); s int := case when p_kind = 'cover' and (select format from public.content_items where id = p_id) = 'reel' and p_slot = 2 then 2 else 1 end; begin
  i := app.content_draft_lock(p_id);
  if p_kind not in ('video','image','cover') or (p_kind = 'video' and i.format not in ('reel','story')) or (p_kind = 'image' and i.format = 'reel') then perform app.content_fail('This type of file does not fit this content.', 'file'); end if;
  ext := case when p_kind = 'video' then case p_mime when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' when 'video/webm' then 'webm' end else case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end end;
  if ext is null then perform app.content_fail(case when p_kind = 'video' then 'Use an MP4, MOV or WebM video.' else 'Use a JPG, PNG or WebP image.' end, 'file'); end if;
  if coalesce(p_bytes, 0) < 1 then perform app.content_fail('This file is empty.', 'file'); end if;
  if p_bytes > (case when p_kind = 'video' then 52428800 else 10485760 end) then perform app.content_fail(case when p_kind = 'video' then 'This video is over 50 MB. Upload a copy under 50 MB, and put the link to the full-quality file in the box below.' else 'This image is over 10 MB. Export it smaller.' end, 'file'); end if;
  -- The same file again: continue the unfinished upload.
  select * into m from public.content_media where item_id = p_id and kind = p_kind and name = left(p_name, 200) and bytes = p_bytes and mime = p_mime and status = 'uploading' and (p_kind <> 'cover' or pos = s) and created_at > now() - interval '20 hours' limit 1;
  if m.id is not null then return jsonb_build_object('id', m.id, 'path', m.path); end if;
  if (select count(*) from public.content_media where item_id = p_id and kind = 'image' and in_draft and status = 'ready') >= 20 and p_kind = 'image' then perform app.content_fail('Up to 20 images.', 'file'); end if;
  if app.storage_used() + p_bytes > 1000000000 then perform app.content_fail('The free storage (1 GB) is full. Ask Abhigyan to free space in Content Studio → Library.', 'file'); end if;
  insert into public.content_media (id, item_id, kind, path, name, mime, bytes, uploaded_by, in_draft, pos)
    values (v, p_id, p_kind, p_id || '/' || v || '.' || ext, left(p_name, 200), p_mime, p_bytes, auth.uid(), false, case when p_kind = 'cover' then s else (select coalesce(max(pos), 0) + 1 from public.content_media where item_id = p_id) end) returning * into m;
  return jsonb_build_object('id', m.id, 'path', m.path);
end $$;
create or replace function public.content_media_done(p_media uuid, p_width int, p_height int, p_seconds numeric) returns text language plpgsql security definer set search_path = '' as $$
declare m public.content_media; i public.content_items; sz bigint; begin
  select * into m from public.content_media where id = p_media; if m.id is null then perform app.content_deny(); end if;
  i := app.content_draft_lock(m.item_id);
  if m.status = 'ready' then return null; end if;
  select (metadata->>'size')::bigint into sz from storage.objects where bucket_id = 'content' and name = m.path;
  if sz is null then perform app.content_fail('The upload is not complete yet. Tap Try again.', 'file'); end if;
  if sz <> m.bytes then delete from public.content_media where id = p_media; return 'The file did not arrive correctly. Tap Try again to send it once more.'; end if; -- damaged: start clean next time
  if m.kind in ('video','cover') then perform app.content_media_out(x.id) from public.content_media x where x.item_id = m.item_id and x.kind = m.kind and x.in_draft and x.id <> m.id and (m.kind <> 'cover' or x.pos = m.pos); end if;
  update public.content_media set status = 'ready', in_draft = true, width = nullif(greatest(coalesce(p_width, 0), 0), 0), height = nullif(greatest(coalesce(p_height, 0), 0), 0), seconds = case when p_seconds between 0.1 and 7200 then round(p_seconds, 1) end where id = p_media;
  perform app.content_begun(i);
  return null;
end $$;
create or replace function app.content_problems(i public.content_items, f jsonb) returns text[] language plpgsql stable security definer set search_path = '' as $$
declare p text[] := '{}'; v public.content_media; c public.content_media; n int; x jsonb; r numeric; begin
  select * into v from public.content_media where item_id = i.id and kind = 'video' and in_draft and status = 'ready' limit 1;
  select count(*) into n from public.content_media where item_id = i.id and kind = 'image' and in_draft and status = 'ready';
  if i.format = 'reel' and v.id is null then p := p || 'Upload the reel video.'::text;
  elsif i.format = 'story' and v.id is null and n = 0 then p := p || 'Upload the story image or video.'::text;
  elsif i.format = 'carousel' and n < 2 then p := p || 'Upload at least 2 slides.'::text;
  elsif i.format = 'static' and n < 1 then p := p || 'Upload the post image.'::text; end if;
  if i.format in ('reel','story') and v.id is not null then
    if v.width is null or v.height is null then p := p || 'The browser could not read this video. Export it as MP4 (H.264) and upload again.'::text;
    else r := v.width::numeric / v.height; if r < 0.55 or r > 0.575 then p := p || ('The video is ' || v.width || ' × ' || v.height || '. It must be vertical 9:16, best 1080 × 1920. Export it again.');
      elsif i.format = 'reel' and v.width < 1080 then p := p || ('The video is ' || v.width || ' × ' || v.height || '. Reels need 1080 × 1920 or higher. Export it again in full quality.'); end if; end if;
  end if;
  if i.format = 'reel' then
    for n in 1..2 loop
      select * into c from public.content_media where item_id = i.id and kind = 'cover' and in_draft and status = 'ready' and pos = n limit 1;
      if c.id is null then p := p || ('Upload cover ' || n || case n when 2 then ', in a different style from cover 1.' else '.' end);
      elsif c.width is null or c.width < 1080 then p := p || ('Cover ' || n || ' is ' || coalesce(c.width || ' × ' || c.height, 'too small') || '. Use 1080 × 1920.'); end if;
    end loop;
    if (select count(*) - count(distinct bytes) from public.content_media where item_id = i.id and kind = 'cover' and in_draft and status = 'ready') > 0 then p := p || 'Both covers are the same file. Make the second one in a different style.'::text; end if;
    if jsonb_array_length(coalesce(f->'hashtags', '[]')) = 0 then p := p || 'Add the hashtags.'::text; end if;
  end if;
  if coalesce(f->>'master_url', '') <> '' and f->>'master_url' !~* '^https?://[^\s]+$' then p := p || 'The full-quality video link must start with https://'::text; end if;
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
create or replace function public.content_submit(p_id uuid, p_base int, p_rev int) returns int language plpgsql security definer set search_path = '' as $$
declare i public.content_items; d public.content_drafts; bad text[]; ids uuid[]; covs uuid[]; old public.content_versions; fp text; v int; who text; begin
  i := app.content_draft_lock(p_id);
  select * into d from public.content_drafts where item_id = p_id;
  select coalesce(array_agg(id order by pos, created_at), '{}') into ids from public.content_media where item_id = p_id and kind <> 'cover' and in_draft and status = 'ready';
  select coalesce(array_agg(id order by pos), '{}') into covs from public.content_media where item_id = p_id and kind = 'cover' and in_draft and status = 'ready';
  fp := encode(extensions.digest(coalesce(d.fields, '{}')::text || ids::text || case when i.format = 'reel' then covs::text else coalesce(covs[1]::text, '') end, 'sha256'), 'hex');
  if i.current_version > 0 and fp = (select fingerprint from public.content_versions where item_id = p_id and n = i.current_version) then
    if p_base = i.current_version - 1 then return i.current_version; end if;
    perform app.content_fail('Nothing changed since version ' || i.current_version || '.'); end if;
  if p_base <> i.current_version then perform app.content_fail('Version ' || i.current_version || ' was already submitted. Reload the page.', 'rev'); end if;
  if d.rev is distinct from p_rev then perform app.content_fail('A newer draft was saved in another tab or phone. Reload this page.', 'rev'); end if;
  bad := app.content_problems(i, coalesce(d.fields, '{}'));
  if cardinality(bad) > 0 then perform app.content_fail(array_to_string(bad, E'\n'), 'problems'); end if;
  v := i.current_version + 1; who := split_part(app.actor_name(), ' ', 1);
  select * into old from public.content_versions where item_id = p_id and n = i.current_version;
  -- Two covers: the reviewers choose. A choice already made stays when that same cover is sent again.
  insert into public.content_versions (item_id, n, fields, media, covers, cover, cover_by, cover_at, fingerprint, submitted_by)
    values (p_id, v, d.fields, ids, covs, case when cardinality(covs) < 2 then covs[1] when old.cover = any(covs) then old.cover end,
      case when cardinality(covs) > 1 and old.cover = any(covs) then old.cover_by end, case when cardinality(covs) > 1 and old.cover = any(covs) then old.cover_at end, fp, auth.uid());
  update public.content_media set submitted = true where id = any(ids) or id = any(covs);
  update public.content_items set status = 'submitted', current_version = v, hook = nullif(btrim(d.fields->>'hook'), ''), visual = nullif(btrim(d.fields->>'visual'), ''), updated_at = now() where id = p_id;
  perform app.content_log(p_id, v, 'submitted');
  perform app.content_tell_reviewers('all', 'submitted:' || p_id || ':' || v, case when v = 1 then who || ' submitted: ' else who || ' submitted version ' || v || ': ' end || i.title, case when cardinality(covs) > 1 then 'Watch it, choose one of the two covers, and check the caption and hashtags.' else 'Watch it and check the caption, CTA and sources.' end, '/content/' || p_id || '?v=' || v);
  return v;
end $$;
create or replace function public.content_approve(p_id uuid, p_n int, p_stage text) returns void language plpgsql security definer set search_path = '' as $$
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
  if cardinality(v.covers) > 1 and v.cover is null then perform app.content_fail('Choose one of the two covers first.', 'cover'); end if;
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

-- Both reviewers may choose until final approval; afterwards only the Admin, until it is posted. The latest choice counts, and the other reviewer is told.
create function public.content_cover_pick(p_id uuid, p_n int, p_cover uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i public.content_items; v public.content_versions; k int; who text := split_part(app.actor_name(), ' ', 1); begin
  i := app.content_review_lock(p_id, p_n);
  select * into v from public.content_versions where item_id = p_id and n = p_n;
  k := array_position(v.covers, p_cover);
  if k is null then perform app.content_fail('This cover is not in version ' || p_n || '. Reload the page.', 'stale'); end if;
  if v.cover = p_cover then return; end if;
  if not (i.status in ('submitted','production_approved') or (i.status in ('final_approved','scheduled') and app.content_role() = 'final')) then perform app.content_fail('The cover cannot change any more on this version.', 'stale'); end if;
  update public.content_versions set cover = p_cover, cover_by = auth.uid(), cover_at = now() where item_id = p_id and n = p_n;
  perform app.content_log(p_id, p_n, 'cover', 'Cover ' || k);
  if v.cover_by is not null and v.cover_by <> auth.uid() then
    perform app.content_tell(v.cover_by, 'cover:' || p_id || ':' || p_n || ':' || gen_random_uuid(), who || ' changed the cover: ' || i.title, 'Cover ' || k || ' is chosen now.', '/content/' || p_id || '?v=' || p_n); end if;
end $$;

revoke execute on function public.content_media_begin(uuid, text, text, text, bigint, int), public.content_cover_pick(uuid, int, uuid) from public, anon;
grant execute on function public.content_media_begin(uuid, text, text, text, bigint, int), public.content_cover_pick(uuid, int, uuid) to authenticated;
