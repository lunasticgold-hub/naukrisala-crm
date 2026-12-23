import { TasksView } from '@/components/tasks-view'
import { allRows } from '@/lib/rows'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Task } from '@/lib/leads'
import { getDepts } from '@/lib/workspace-data'
import type { BoardTask } from '@/lib/workspace'

export const metadata = { title: 'Tasks' }
export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string; task?: string }> }) {
  const me = await getMe()
  const c = await db()
  const [tasks, { data: people }, { data: board }, depts] = await Promise.all([
    allRows<Task>((a, z) => c.from('tasks').select('*').order('due_at', { ascending: true, nullsFirst: false }).order('id').range(a, z), 10_000),
    c.rpc('team_directory'),
    c.rpc('team_board', {}),
    getDepts(),
  ])
  const leadIds = [...new Set(tasks.map((t) => t.lead_id).filter(Boolean))] as string[]
  const { data: leads } = leadIds.length ? await c.from('leads').select('id, full_name').in('id', leadIds.slice(0, 1000)) : { data: [] }
  const { view, task } = await searchParams
  return <TasksView tasks={tasks} people={(people ?? []) as { id: string; full_name: string; role: string }[]} leads={Object.fromEntries((leads ?? []).map((l) => [l.id, l.full_name]))}
    me={{ id: me.id, role: me.role }} start={view === 'sent' || view === 'team' ? view : 'mine'} board={(board ?? []) as BoardTask[]} depts={depts} openId={task && /^[0-9a-f-]{36}$/.test(task) ? task : undefined} />
}
