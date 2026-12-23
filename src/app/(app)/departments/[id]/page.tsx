import { notFound } from 'next/navigation'
import { BossOnly } from '@/components/boss-only'
import { DeptView } from '@/components/dept-view'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import { getAnnouncements, getDepts, getMyDepts, getProgress, postRights } from '@/lib/workspace-data'
import { weekRange, istDay, type BoardTask, type Dir, type Kpi } from '@/lib/workspace'

export const metadata = { title: 'Department' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const me = await getMe()
  const [depts, mine] = await Promise.all([getDepts(), getMyDepts(me.id)])
  const inside = mine.some((m) => m.department_id === id)
  if (me.role === 'caller' && !inside) return <BossOnly me={me} />
  if (id === 'finance' && me.role !== 'admin' && !inside) return <BossOnly me={me} finance />
  const dept = depts.find((d) => d.id === id)
  if (!dept) notFound()
  const c = await db()
  const [{ data: board }, today, { data: kpis }, anns, { count }, { data: people }, rights] = await Promise.all([
    c.rpc('team_board', { p_department: id, p_days: 14 }), getProgress(),
    c.rpc('department_kpis', { p_dept: id, p_from: weekRange().from, p_to: istDay() }),
    getAnnouncements([], id), c.from('brain_pages').select('id', { count: 'exact', head: true }).eq('section', id).neq('status', 'archived'),
    c.rpc('team_directory'), postRights(me),
  ])
  return <DeptView dept={dept} depts={depts} board={(board ?? []) as BoardTask[]} members={today.filter((p) => p.departments.includes(id))} kpis={(kpis ?? []) as Kpi[]} anns={anns} brainCount={count ?? 0}
    people={((people ?? []) as Dir[]).map((p) => ({ id: p.id, full_name: p.full_name, role: p.role }))} me={{ id: me.id, role: me.role }} canPostAll={rights.all} postDepts={rights.depts} />
}
