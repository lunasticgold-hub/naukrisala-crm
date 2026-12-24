import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/env'
import { call, cronAllowed, fail, json, makeQueue, missingSetup, Oops } from '@/lib/job-alerts-server'

export const maxDuration = 60
/** Every morning at 04:08 UTC (09:38 in India) by Vercel Cron, which sends CRON_SECRET. Makes nothing before the cutover date. */
async function run(req: Request) {
  if (!cronAllowed(req)) return new Response('Not allowed', { status: 401 })
  try {
    if (missingSetup().length) throw new Oops('Not set up.', 503)
    const c: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    if (!(await call<{ live: boolean }>(c, 'job_alerts_cron', { p_rows: null, p_none: null, p_subscribers: 0 })).live) return json({ ok: true, live: false })
    return json(await makeQueue((p_rows, p_none, p_subscribers) => call(c, 'job_alerts_cron', { p_rows, p_none, p_subscribers }), null, true))
  } catch (e) { return fail(e) }
}
export { run as GET, run as POST } // Vercel Cron always calls with GET
