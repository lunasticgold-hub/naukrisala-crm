import { call, fail, idOf, json, sender } from '@/lib/job-alerts-server'
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try { const { c } = await sender(); const b = await req.json().catch(() => ({})); await call(c, 'job_alerts_skip', { p_id: idOf((await params).id), p_reason: String(b?.reason ?? '') }); return json({ ok: true }) } catch (e) { return fail(e) }
}
