import { ReviewQueue } from '@/components/review-queue'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Task } from '@/lib/leads'

export const metadata = { title: 'Review queue' }
export default async function Page() {
  await requireAdmin()
  const c = await db()
  const [{ data: tasks }, { data: people }] = await Promise.all([
    c.from('tasks').select('*').eq('approval_status', 'pending').order('submitted_at', { ascending: false }).returns<Task[]>(),
    c.rpc('team_directory'),
  ])
  const list = tasks ?? []
  const mids = [...new Set(list.map((t) => t.source_meeting_id).filter(Boolean))] as string[]
  const lids = [...new Set(list.map((t) => t.lead_id).filter(Boolean))] as string[]
  const [{ data: meetings }, { data: leads }] = await Promise.all([
    mids.length ? c.from('meetings').select('id, title, starts_at').in('id', mids) : Promise.resolve({ data: [] as { id: string; title: string; starts_at: string }[] }),
    lids.length ? c.from('leads').select('id, full_name').in('id', lids) : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
  ])
  return <ReviewQueue tasks={list} people={(people ?? []) as { id: string; full_name: string; role: string }[]}
    meetings={Object.fromEntries((meetings ?? []).map((m) => [m.id, m]))} leads={Object.fromEntries((leads ?? []).map((l) => [l.id, l.full_name]))} />
}
