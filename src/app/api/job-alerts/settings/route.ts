import { call, fail, json, Oops, sender } from '@/lib/job-alerts-server'
/** Admin only: the test signup, and the day the old digest is switched off. */
export async function POST(req: Request) {
  try {
    const { c, role } = await sender(); if (role !== 'admin') throw new Oops('Only Abhigyan can change this.', 403)
    const b = (await req.json().catch(() => ({}))) as { live_from?: string; test_alert_id?: number }; const p: Record<string, unknown> = {}
    if (b.live_from !== undefined) { if (b.live_from && !/^\d{4}-\d\d-\d\d$/.test(b.live_from)) throw new Oops('Choose a date.'); p.live_from = b.live_from }
    if (b.test_alert_id !== undefined) { if (!Number.isSafeInteger(b.test_alert_id)) throw new Oops('Choose a signup.'); p.test_alert_id = b.test_alert_id }
    if (!Object.keys(p).length) throw new Oops('Nothing to save.')
    await call(c, 'job_alerts_settings_save', { p }); return json({ ok: true })
  } catch (e) { return fail(e) }
}
