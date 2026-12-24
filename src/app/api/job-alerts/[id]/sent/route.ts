import { call, fail, idOf, json, recordSent, sender } from '@/lib/job-alerts-server'
/** The website's send history first, then "sent" here. If the history fails, it stays claimed. */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { c } = await sender(); const p_id = idOf((await params).id)
    const q = await call<{ done: boolean; alert_id: number; job_ids: string[] }>(c, 'job_alerts_confirm', { p_id })
    if (!q.done) { await recordSent(q.alert_id, q.job_ids); await call(c, 'job_alerts_sent', { p_id }) }
    return json({ ok: true })
  } catch (e) { return fail(e) }
}
