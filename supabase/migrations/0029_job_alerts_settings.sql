-- Supabase refuses an UPDATE without a WHERE that comes through the API, so choosing the test signup or the start date failed.
create or replace function public.job_alerts_settings_save(p_proof text, p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.ja_check(p_proof); perform app.require_admin();
  update public.job_alert_settings set live_from = case when p ? 'live_from' then nullif(p->>'live_from', '')::date else live_from end, test_alert_id = case when p ? 'test_alert_id' then nullif(p->>'test_alert_id', '')::bigint else test_alert_id end, updated_at = now() where id = 1;
  perform app.ja_audit(case when p ? 'live_from' then 'job_alerts_cutover' else 'job_alerts_test' end, 'settings', coalesce(p->>'live_from', 'test signup'));
end $$;
