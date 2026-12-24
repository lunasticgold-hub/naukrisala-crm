import { waLink } from '@/lib/job-alerts'
import { call, fail, idOf, json, sender } from '@/lib/job-alerts-server'
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const { c } = await sender(); const q = await call<{ whatsapp: string; message: string }>(c, 'job_alerts_claim', { p_id: idOf((await params).id) }); return json({ link: waLink(q.whatsapp, q.message) }) } catch (e) { return fail(e) }
}
