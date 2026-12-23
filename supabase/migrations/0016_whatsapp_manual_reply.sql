-- 0016: WhatsApp replies prepared in the CRM and sent by hand. Only two facts are recorded: "draft opened" and "sent, staff confirmed".
-- The message text and the WhatsApp link never reach the database.

-- One entry per draft and event, however many times it is tapped.
create unique index activities_wa_draft_idx on public.activities (lead_id, (meta->>'draft'), (meta->>'event')) where kind = 'whatsapp' and meta ? 'draft';

create function public.wa_draft_event(p_lead uuid, p_draft uuid, p_event text, p_template text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare tpl text := (select name from public.templates where key = p_template);
begin
  perform app.lead_check(p_lead);
  if p_draft is null or p_event is null or p_event not in ('opened', 'sent') then raise exception 'Unknown action.' using errcode = 'P0001'; end if;
  insert into public.activities (lead_id, actor_id, actor_name, kind, summary, meta)
    values (p_lead, auth.uid(), app.actor_name(), 'whatsapp',
      case p_event when 'sent' then 'WhatsApp reply: Sent · staff confirmed' else 'WhatsApp draft opened' end,
      jsonb_build_object('draft', p_draft, 'event', p_event) || case when tpl is null then '{}'::jsonb else jsonb_build_object('template', p_template) end)
    on conflict (lead_id, (meta->>'draft'), (meta->>'event')) where kind = 'whatsapp' and meta ? 'draft' do nothing;
  return case when found then 'recorded' else 'already_recorded' end;   -- the lead itself (stage, last contacted) is never changed here
end $$;
revoke execute on function public.wa_draft_event(uuid, uuid, text, text) from public, anon;
grant execute on function public.wa_draft_event(uuid, uuid, text, text) to authenticated;

-- The old pop-up wrote "WhatsApp sent" as soon as the link was opened. A screen still open from before now records the truth.
create or replace function public.lead_whatsapp(p_id uuid, p_template text) returns void language plpgsql security definer set search_path = '' as $$
begin perform public.wa_draft_event(p_id, gen_random_uuid(), 'opened', p_template); end $$;

-- A wrong WhatsApp number is refused. Before, it was silently replaced by the mobile number.
do $$ declare d text := pg_get_functiondef('public.lead_update(uuid,jsonb)'::regprocedure); a text := '  update public.leads set full_name =';
begin
  if position(a in d) = 0 then raise exception 'lead_update has changed'; end if;
  execute replace(d, a, '  if nullif(btrim(p->>''whatsapp''), '''') is not null and app.mobile(p->>''whatsapp'') is null then raise exception ''Enter a 10-digit Indian WhatsApp number, or leave it empty to use the mobile.'' using errcode = ''P0001'', hint = ''whatsapp''; end if;' || chr(10) || a);
end $$;
