import { call, fail, idOf, json, sender } from '@/lib/job-alerts-server'
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const { c } = await sender(); await call(c, 'job_alerts_release', { p_id: idOf((await params).id) }); return json({ ok: true }) } catch (e) { return fail(e) }
}
