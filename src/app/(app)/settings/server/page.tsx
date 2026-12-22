import { Back } from '@/components/back'
import { ServerHealth } from '@/components/server-health'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Free server' }
export const dynamic = 'force-dynamic'
export default async function Page() {
  await requireAdmin()
  const c = await db()
  const [{ data: st }, { data: has }, { data: jobs }, { count: waiting }] = await Promise.all([
    c.from('worker_state').select('heartbeat_at, version, base_url, wa_status, wa_number, info').eq('id', 1).maybeSingle(),
    c.rpc('server_configured'),
    c.from('meeting_jobs').select('status, finished_at, error').order('created_at', { ascending: false }).limit(50),
    c.from('whatsapp_messages').select('id', { count: 'exact', head: true }).in('status', ['queued', 'retry']),
  ])
  return <><Back /><PageHead title="Free server" sub="One free always-on computer runs WhatsApp alerts, meeting transcription and AI notes. Cost: ₹0 a month." />
    <ServerHealth st={st as never} hasKey={Boolean(has)} jobs={(jobs ?? []) as never} waWaiting={waiting ?? 0} /></>
}
