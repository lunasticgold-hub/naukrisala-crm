import { call, fail, json, Oops, sender, setOptedOut } from '@/lib/job-alerts-server'
/** The body holds the signup's id, never the phone number. */
export async function POST(req: Request) {
  try {
    const { c } = await sender(); const id = Number((await req.json().catch(() => ({})))?.alert_id); if (!Number.isSafeInteger(id) || id < 1) throw new Oops('Subscriber not found.', 404)
    await call(c, 'job_alerts_today') // the database agrees that this person may, before the website is changed
    const g = await setOptedOut(id, false); const removed = await call<number>(c, 'job_alerts_opted', { p_whatsapp: g.whatsapp, p_track: g.track, p_name: g.name, p_alert: g.alert_id, p_out: false })
    return json({ ok: true, items: removed })
  } catch (e) { return fail(e) }
}
