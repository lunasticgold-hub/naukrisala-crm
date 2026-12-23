import { ChevronRight, Lock } from 'lucide-react'
import Link from 'next/link'
import { BossOnly } from '@/components/boss-only'
import { PageHead } from '@/components/ui'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import { getDepts, getMyDepts, getProgress } from '@/lib/workspace-data'
import type { BoardTask, Dir } from '@/lib/workspace'

export const metadata = { title: 'Departments' }
export default async function Page() {
  const me = await getMe()
  if (me.role === 'caller') return <BossOnly me={me} />
  const finance = me.role === 'admin' || (await getMyDepts(me.id)).some((m) => m.department_id === 'finance')
  const c = await db()
  const [depts, week, { data: board }, { data: people }, { data: holders }] = await Promise.all([getDepts(), getProgress('week'), c.rpc('team_board', { p_days: 7 }), c.rpc('team_directory'), c.from('org_placeholders').select('department_id,label,status')])
  const b = (board ?? []) as BoardTask[]; const ppl = (people ?? []) as Dir[]
  return (
    <>
      <PageHead title="Departments" sub="Every team’s board, deadlines, numbers and Brain section." />
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{depts.map((d) => {
        const members = ppl.filter((p) => p.departments.includes(d.id)); const wk = week.filter((p) => p.departments.includes(d.id))
        const due = wk.reduce((s, p) => s + p.due_so_far, 0), doneDue = wk.reduce((s, p) => s + p.done_of_due, 0)
        const open = b.filter((t) => t.department_id === d.id && t.status !== 'completed'); const blocked = open.filter((t) => t.status === 'blocked').length
        const lead = ppl.find((p) => p.id === d.lead_user_id); const planned = (holders ?? []).filter((h) => h.department_id === d.id)
        return (
          <li key={d.id}><Link href={`/departments/${d.id}`} className="card flex h-full flex-col p-4 hover:border-blue">
            <span className="flex items-center gap-2"><span aria-hidden className="size-3 rounded-full" style={{ background: d.colour }} /><span className="min-w-0 flex-1 truncate font-semibold">{d.name}</span><ChevronRight size={18} className="text-muted" /></span>
            <span className="mt-1 text-sm text-muted">{d.status === 'tbc' ? <b className="text-warn">Owner TBC</b> : lead ? `Lead: ${lead.full_name}` : 'No lead yet'} · {members.length} {members.length === 1 ? 'person' : 'people'}{planned.length ? ` · ${planned.map((h) => h.label).join(', ')} planned` : ''}</span>
            {d.id === 'finance' && !finance ? <span className="mt-3 flex items-center gap-2 rounded-lg bg-line/50 px-3 py-3 text-sm text-muted"><Lock size={16} /> Numbers are for Admin only</span> : <span className="mt-3 grid grid-cols-3 gap-2 text-center">
              <span><b className="block text-xl tabular-nums">{due ? `${Math.round((100 * doneDue) / due)}%` : '—'}</b><span className="text-xs text-muted">this week</span></span>
              <span><b className="block text-xl tabular-nums">{open.length}</b><span className="text-xs text-muted">open</span></span>
              <span><b className={`block text-xl tabular-nums ${blocked ? 'text-bad' : ''}`}>{blocked}</b><span className="text-xs text-muted">blocked</span></span>
            </span>}
          </Link></li>)
      })}</ul>
    </>
  )
}
