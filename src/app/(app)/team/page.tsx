import { redirect } from 'next/navigation'
import { AddMember } from '@/components/member-admin'
import { TeamView, type Row } from '@/components/team-view'
import { PageHead } from '@/components/ui'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Member } from '@/lib/types'

export const metadata = { title: 'Team' }
export const dynamic = 'force-dynamic'
const day = (offset: number) => new Date(Date.now() + 330 * 60000 - offset * 864e5).toISOString().slice(0, 10)

export default async function Page({ searchParams }: { searchParams: Promise<{ show?: string; range?: string }> }) {
  const me = await getMe()
  if (me.role === 'caller') redirect(`/team/${me.id}`)
  const { show, range } = await searchParams
  const r = range === 'yesterday' ? [day(1), day(1)] : range === 'week' ? [day(6), day(0)] : [day(0), day(0)]
  const c = await db()
  const [{ data: rows }, { data: users }] = await Promise.all([
    c.rpc('team_workflow', { p_from: r[0], p_to: r[1] }),
    c.from('users').select('*').is('removed_at', null).order('full_name').returns<Member[]>(),
  ])
  const list = (rows ?? []) as Row[]
  return (
    <>
      <PageHead title={me.role === 'admin' ? 'Team · All workflow' : 'Team'} sub={me.role === 'admin' ? 'Everyone’s calls, tasks and daily updates. Tap a person for their full history.' : 'Your team’s work, and other Managers’ headline numbers.'}>
        {me.role === 'admin' && <AddMember bosses={users ?? []} />}
      </PageHead>
      <TeamView rows={list} me={{ id: me.id, role: me.role }} start={show ?? 'all'} range={range ?? 'today'} names={Object.fromEntries((users ?? []).map((u) => [u.id, u.full_name]))} />
    </>
  )
}
