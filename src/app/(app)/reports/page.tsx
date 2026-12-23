import { Reports } from '@/components/reports'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Reports' }
export const dynamic = 'force-dynamic'
const ist = (offset: number) => new Date(Date.now() + 330 * 60000 - offset * 864e5).toISOString().slice(0, 10)

export default async function Page({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const me = await getMe()
  const range = (await searchParams).range ?? '7'
  const days = range === '1' ? 0 : range === '30' ? 29 : 6
  const from = ist(days), to = ist(0)
  const start = new Date(`${from}T00:00:00+05:30`).toISOString()
  const c = await db()
  const [{ data: people }, { data: leads }, { data: calls }, { data: ups }] = await Promise.all([
    c.rpc('team_workflow', { p_from: from, p_to: to }),
    c.from('leads').select('stage, source, created_at, owner_id').limit(10000),
    c.from('calls').select('id, outcome, created_at, note, duration_s, caller_id, leads(id, full_name, course)').gte('created_at', start).order('created_at', { ascending: false }).limit(10000),
    c.from('daily_updates').select('user_id, day').gte('day', from),
  ])
  return <Reports me={{ id: me.id, role: me.role }} range={range} from={from} to={to} people={(people ?? []) as never} leads={leads ?? []} calls={(calls ?? []) as never} updates={ups ?? []} />
}
