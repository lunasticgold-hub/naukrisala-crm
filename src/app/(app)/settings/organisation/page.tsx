import { Back } from '@/components/back'
import { OrgSettings } from '@/components/settings-workspace'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import { getDepts, getLines, getPlaceholders, getThresholds } from '@/lib/workspace-data'
import type { Kpi } from '@/lib/workspace'

export const metadata = { title: 'Organisation' }
export default async function Page({ searchParams }: { searchParams: Promise<{ person?: string }> }) {
  await requireAdmin()
  const c = await db()
  const [{ data: users }, { data: ud }, depts, lines, holders, th, { data: kpis }] = await Promise.all([
    c.from('users').select('id,full_name,role,title,away_from,away_until,is_active,removed_at,is_sample').eq('is_active', true).is('removed_at', null).order('full_name'),
    c.from('user_departments').select('user_id,department_id,can_publish'), getDepts(), getLines(), getPlaceholders(), getThresholds(),
    c.rpc('department_kpis', { p_dept: null }),
  ])
  const people = (users ?? []).map((u) => ({ id: u.id, full_name: u.full_name, role: u.role, title: u.title, away_from: u.away_from, away_until: u.away_until,
    departments: (ud ?? []).filter((x) => x.user_id === u.id).map((x) => x.department_id), publish: (ud ?? []).filter((x) => x.user_id === u.id && x.can_publish).map((x) => x.department_id) }))
  const order = { admin: 0, manager: 1, caller: 2 } as Record<string, number>
  return (<><Back /><PageHead title="Organisation" sub="Departments and reporting lines. Changes are audit-logged and update the org chart at once." />
    <OrgSettings people={people.sort((a, b) => order[a.role] - order[b.role] || a.full_name.localeCompare(b.full_name))} depts={depts} lines={lines} holders={holders} kpis={(kpis ?? []) as Kpi[]} th={th} focus={(await searchParams).person} /></>)
}
