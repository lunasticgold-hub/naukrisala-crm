import { TasksView } from '@/components/tasks-view'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Task } from '@/lib/leads'

export const metadata = { title: 'Tasks' }
export default async function Page() {
  const me = await getMe()
  const c = await db()
  const [{ data: tasks }, { data: people }] = await Promise.all([
    c.from('tasks').select('*').order('due_at', { ascending: true, nullsFirst: false }).limit(2000).returns<Task[]>(),
    c.from('users').select('id, full_name, role, is_active').order('full_name'),
  ])
  const leadIds = [...new Set((tasks ?? []).map((t) => t.lead_id).filter(Boolean))] as string[]
  const { data: leads } = leadIds.length ? await c.from('leads').select('id, full_name').in('id', leadIds.slice(0, 1000)) : { data: [] }
  return <TasksView tasks={tasks ?? []} people={people ?? []} leads={Object.fromEntries((leads ?? []).map((l) => [l.id, l.full_name]))} me={{ id: me.id, role: me.role }} />
}
