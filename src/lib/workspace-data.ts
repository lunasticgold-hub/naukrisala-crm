import 'server-only'
import { cache } from 'react'
import { db } from './supabase'
import { istDay, weekRange, type Announcement, type Dept, type Line, type Placeholder, type Progress } from './workspace'

export const getDepts = cache(async () => ((await (await db()).from('departments').select('*').order('sort')).data ?? []) as Dept[])
export const getLines = cache(async () => ((await (await db()).from('reporting_lines').select('user_id,manager_id,line_type,is_primary')).data ?? []) as Line[])
export const getPlaceholders = cache(async () => ((await (await db()).from('org_placeholders').select('*').order('sort')).data ?? []) as Placeholder[])
export const getMyDepts = cache(async (me: string) => ((await (await db()).from('user_departments').select('department_id,can_publish').eq('user_id', me)).data ?? []) as { department_id: string; can_publish: boolean }[])
export const getThresholds = cache(async () => (((await (await db()).from('app_settings').select('value').eq('key', 'progress').maybeSingle()).data?.value) ?? { green_pct: 70, amber_pct: 40, red_overdue: 3, overloaded: 15 }) as { green_pct: number; amber_pct: number; red_overdue: number; overloaded: number })

export function rangeDates(range?: string) {
  if (range === 'week') { const w = weekRange(0); return { from: w.from, to: istDay(), label: 'This week' } }
  if (range === 'last_week') { const w = weekRange(-1); return { ...w, label: 'Last week' } }
  return { from: istDay(), to: istDay(), label: 'Today' }
}
export const getProgress = cache(async (range?: string) => {
  const r = rangeDates(range)
  const { data } = await (await db()).rpc('team_progress', { p_from: r.from, p_to: r.to })
  return (data ?? []) as Progress[]
})
export async function getAnnouncements(myDepts: string[], dept?: string, all = false) {
  const c = await db()
  let q = c.from('announcements').select('*').gt('pinned_until', new Date().toISOString()).order('created_at', { ascending: false }).limit(20)
  if (dept) q = q.eq('department_id', dept)
  const list = ((await q).data ?? []) as Announcement[]
  return dept || all ? list : list.filter((a) => !a.department_id || myDepts.includes(a.department_id))
}
/** Who may post: Admin and Managers to everyone; department leads, publishers and Managers to their departments. */
export async function postRights(me: { id: string; role: string }) {
  const [depts, mine] = await Promise.all([getDepts(), getMyDepts(me.id)])
  if (me.role === 'admin') return { all: true, depts: depts.map((d) => d.id) }
  const ids = depts.filter((d) => d.lead_user_id === me.id || mine.some((m) => m.department_id === d.id && (m.can_publish || me.role === 'manager'))).map((d) => d.id)
  return { all: me.role === 'manager', depts: ids }
}
