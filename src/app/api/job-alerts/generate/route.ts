import { call, fail, json, makeQueue, sender } from '@/lib/job-alerts-server'
import type { Today } from '@/lib/job-alerts'
export const maxDuration = 60
export async function POST() {
  try {
    const { c } = await sender(); const { settings: s } = await call<Today>(c, 'job_alerts_today')
    return json(await makeQueue((p_rows, p_none, p_subscribers) => call(c, 'job_alerts_add', { p_rows, p_none, p_subscribers }), s.test_alert_id, s.live))
  } catch (e) { return fail(e) }
}
