import { call, fail, json, Oops, sender } from '@/lib/job-alerts-server'
export async function GET(req: Request) {
  try { const { c } = await sender(); const day = new URL(req.url).searchParams.get('date') ?? ''; if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw new Oops('Choose a date.'); return json({ list: await call(c, 'job_alerts_history', { p_day: day }) }) } catch (e) { return fail(e) }
}
