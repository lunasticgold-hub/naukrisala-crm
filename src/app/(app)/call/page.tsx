import { CallQueue } from '@/components/call-queue'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Lead, Template } from '@/lib/leads'
import { istDay } from '@/lib/workspace'

export const metadata = { title: 'Call queue' }
export const dynamic = 'force-dynamic'
export default async function Page() {
  const me = await getMe()
  const c = await db()
  const [{ data: queue }, { data: templates }, { data: script }, { data: last }, { data: brain }] = await Promise.all([
    c.rpc('call_queue', { p_filter: 'all' }),
    c.from('templates').select('key, name, body').order('sort').returns<Template[]>(),
    c.from('app_settings').select('value').eq('key', 'caller_script').maybeSingle(),
    c.from('activities').select('lead_id, summary, kind, created_at').in('kind', ['call', 'note']).order('id', { ascending: false }).limit(500),
    c.from('brain_pages').select('id,title').eq('section', 'calling').eq('status', 'published').in('page_type', ['script', 'faq', 'template', 'sop']).order('pinned', { ascending: false }).limit(6),
  ])
  const lastNote: Record<string, string> = {}
  for (const a of last ?? []) if (a.lead_id && !lastNote[a.lead_id]) lastNote[a.lead_id] = a.summary
  const today = await c.from('calls').select('outcome').eq('caller_id', me.id).gte('created_at', `${istDay()}T00:00:00+05:30`)
  return <CallQueue queue={(queue ?? []) as Lead[]} templates={templates ?? []} script={String(script?.value ?? '')} lastNote={lastNote} me={{ id: me.id, name: me.full_name }}
    brain={brain ?? []} todayCalls={today.data?.length ?? 0} todayConnects={today.data?.filter((x) => !['no_answer', 'busy', 'switched_off', 'wrong_number'].includes(x.outcome)).length ?? 0} />
}
