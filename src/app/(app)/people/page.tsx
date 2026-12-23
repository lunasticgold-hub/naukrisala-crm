import { BossOnly } from '@/components/boss-only'
import { PeopleView } from '@/components/people-view'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import { getDepts, getLines, getPlaceholders, getProgress, getThresholds } from '@/lib/workspace-data'
import type { Dir } from '@/lib/workspace'

export const metadata = { title: 'People' }
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string; range?: string }> }) {
  const me = await getMe()
  if (me.role === 'caller') return <BossOnly me={me} />
  const { tab = 'org', range = 'today' } = await searchParams
  const r = ['today', 'week', 'last_week'].includes(range) ? range : 'today'
  const [{ data: people }, progress, depts, lines, holders, th] = await Promise.all([(await db()).rpc('team_directory'), getProgress(r), getDepts(), getLines(), getPlaceholders(), getThresholds()])
  return <PeopleView tab={['org', 'directory', 'progress'].includes(tab) ? tab : 'org'} people={(people ?? []) as Dir[]} progress={progress} depts={depts} lines={lines} holders={holders} me={{ id: me.id, role: me.role }} range={r} th={th} />
}
