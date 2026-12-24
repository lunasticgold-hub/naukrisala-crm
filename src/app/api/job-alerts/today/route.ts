import { call, fail, json, sender, withLinks } from '@/lib/job-alerts-server'
export async function GET() { try { const { c } = await sender(); return json(withLinks(await call(c, 'job_alerts_today'))) } catch (e) { return fail(e) } }
