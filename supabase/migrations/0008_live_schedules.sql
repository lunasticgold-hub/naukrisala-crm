-- Live project only (needs pg_cron + pg_net). Applied by hand after deploying the wa-dispatch edge function.
-- update public.app_settings set value = jsonb_set(value, '{dispatch_url}', to_jsonb('https://<project>.supabase.co/functions/v1/wa-dispatch'::text)) where key = 'whatsapp';
do $$ begin
  perform cron.schedule('naukrisala-wa-retry', '* * * * *', $c$select net.http_post(url := (select value->>'dispatch_url' from public.app_settings where key = 'whatsapp'), body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb) where exists (select 1 from public.whatsapp_messages where status in ('queued','retry') and next_try_at <= now()) and (select value->>'dispatch_url' from public.app_settings where key = 'whatsapp') is not null$c$);
exception when others then raise notice 'pg_cron not available here: %', sqlerrm;
end $$;
