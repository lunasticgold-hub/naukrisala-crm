'use client'

import { Download } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { dateTime } from '@/lib/format'
import { OUTCOMES, outcomeLabel, STAGES } from '@/lib/leads'
import type { Row } from './team-view'
import { button, inputClass, PageHead } from './ui'

type C = { id: string; outcome: string; created_at: string; note: string | null; duration_s: number; caller_id: string; leads: { id: string; full_name: string; course: string | null } | null }
type L = { stage: string; source: string; created_at: string; owner_id: string | null }
export function Reports({ me, range, from, to, people, leads, calls, updates }: { me: { id: string; role: string }; range: string; from: string; to: string; people: Row[]; leads: L[]; calls: C[]; updates: { user_id: string; day: string }[] }) {
  const router = useRouter()
  const active = people.filter((p) => p.is_active)
  const sum = (k: keyof Row) => active.filter((p) => !p.peer).reduce((a, p) => a + Number(p[k] ?? 0), 0)
  const newLeads = leads.filter((l) => l.created_at.slice(0, 10) >= from).length
  const kpis = [['Calls', sum('calls')], ['Connected', sum('connected')], ['Demos booked', sum('demos')], ['Enrolled', sum('enrolled')], ['Tasks done', sum('tasks_done')], ['New leads', newLeads]] as const
  const stageCounts = STAGES.map((s) => ({ ...s, n: leads.filter((l) => l.stage === s.key).length }))
  const maxStage = Math.max(1, ...stageCounts.map((s) => s.n))
  const sources = Object.entries(leads.filter((l) => l.created_at.slice(0, 10) >= from).reduce<Record<string, number>>((a, l) => ((a[l.source] = (a[l.source] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1])
  const outcomes = OUTCOMES.map((o) => ({ ...o, n: calls.filter((c) => c.outcome === o.key).length })).filter((o) => o.n > 0).sort((a, b) => b.n - a.n)
  const days = Math.round((+new Date(to) - +new Date(from)) / 864e5) + 1
  const rate = (id: string) => `${new Set(updates.filter((u) => u.user_id === id).map((u) => u.day)).size}/${days}`
  const csv = () => {
    const head = ['Name', 'Role', 'Calls', 'Connected', 'Demos', 'Tasks done', 'Overdue', 'Open leads', 'Enrolled', 'Daily updates']
    const body = active.map((p) => [p.full_name, p.role, p.calls, p.connected, p.demos, p.tasks_done, p.overdue, p.open_leads, p.enrolled, rate(p.id)].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.join(','), ...body].join('\n')], { type: 'text/csv' })); a.download = `naukrisala-report-${from}-to-${to}.csv`; a.click()
  }
  const who = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const [q, setQ] = useState(''); const [many, setMany] = useState(20)
  const found = calls.filter((c) => { const s = q.trim().toLowerCase(); return !s || (c.note ?? '').toLowerCase().includes(s) || (c.leads?.full_name ?? '').toLowerCase().includes(s) || outcomeLabel(c.outcome).toLowerCase().includes(s) })
  const callCsv = () => {
    const cell = (x: unknown) => { const v = String(x ?? ''); return `"${(/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"` }
    const body = found.map((c) => [dateTime(c.created_at), who[c.caller_id] ?? '', c.leads?.full_name ?? '', c.leads?.course ?? '', outcomeLabel(c.outcome), Math.round(c.duration_s / 6) / 10, c.note ?? ''].map(cell).join(','))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + ['Date,Caller,Lead,Course,Outcome,Minutes,Comment', ...body].join('\n')], { type: 'text/csv' })); a.download = `naukrisala-calls-${from}-to-${to}.csv`; a.click()
  }
  const Bar = ({ label, n, max, cls }: { label: string; n: number; max: number; cls?: string }) => (
    <li className="grid grid-cols-[minmax(0,9rem)_1fr_2.5rem] items-center gap-2 text-sm"><span className="truncate">{label}</span><span className="h-3 overflow-hidden rounded-full bg-line/60"><span className={`block h-full rounded-full ${cls ?? 'bg-blue'}`} style={{ width: `${(n / max) * 100}%` }} /></span><span className="text-right tabular-nums">{n}</span></li>
  )
  return (
    <>
      <PageHead title="Reports" sub={me.role === 'caller' ? 'Your own numbers.' : me.role === 'manager' ? 'Your team, with other Managers for comparison.' : 'Everyone.'}>
        <select value={range} onChange={(e) => router.push(`/reports?range=${e.target.value}`)} aria-label="Period" className={inputClass + ' w-auto'}><option value="1">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select>
        {me.role !== 'caller' && <button onClick={csv} className={button('secondary', 'sm')}><Download size={18} /> CSV</button>}
      </PageHead>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{kpis.map(([l, n]) => <div key={l} className="card p-4"><p className="text-sm text-muted">{l}</p><p className="mt-1 text-3xl font-bold tabular-nums">{n}</p></div>)}</div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5"><h2 className="mb-3 text-lg font-semibold">Pipeline now</h2><ul className="space-y-2">{stageCounts.map((s) => <Bar key={s.key} label={s.label} n={s.n} max={maxStage} />)}</ul></section>
        <div className="space-y-5">
          <section className="card p-5"><h2 className="mb-3 text-lg font-semibold">Call outcomes</h2>{outcomes.length ? <ul className="space-y-2">{outcomes.map((o) => <Bar key={o.key} label={o.label} n={o.n} max={outcomes[0].n} cls="bg-ok" />)}</ul> : <p className="text-sm text-muted">No calls in this period.</p>}</section>
          <section className="card p-5"><h2 className="mb-3 text-lg font-semibold">New leads by source</h2>{sources.length ? <ul className="space-y-2">{sources.map(([s, n]) => <Bar key={s} label={s} n={n} max={sources[0][1]} cls="bg-amber-500" />)}</ul> : <p className="text-sm text-muted">No new leads in this period.</p>}</section>
        </div>
      </div>
      <section className="mt-6">
        <div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="mr-auto text-lg font-semibold">Calls and comments <span className="text-sm font-normal text-muted">{found.length}</span></h2>
          <input value={q} onChange={(e) => { setQ(e.target.value); setMany(20) }} placeholder="Search comments" aria-label="Search calls and comments" className={inputClass + ' !h-11 max-w-56'} />
          {calls.length > 0 && <button onClick={callCsv} className={button('secondary', 'sm')}><Download size={18} /> Calls CSV</button>}</div>
        {found.length ? <ul className="card divide-y divide-line">{found.slice(0, many).map((c) => <li key={c.id} className="px-4 py-3"><p className="flex flex-wrap items-baseline gap-x-2 text-sm">{c.leads ? <Link href={`/leads/${c.leads.id}`} className="font-semibold text-blue-text hover:underline">{c.leads.full_name.replace('[Sample] ', '')}</Link> : <b>Lead</b>}<span className="font-medium">{outcomeLabel(c.outcome)}</span><span className="text-xs text-muted">{who[c.caller_id] ?? 'Someone'} · {dateTime(c.created_at)}</span></p>{c.note && <p className="mt-0.5 break-words text-sm">{c.note}</p>}</li>)}</ul>
          : <p className="card p-5 text-sm text-muted">{calls.length ? 'No call matches this search.' : 'No calls in this period.'}</p>}
        {found.length > many && <button onClick={() => setMany(many + 50)} className={button('ghost', 'sm') + ' mt-2'}>Show more</button>}
      </section>
      {active.length > 0 && (
        <section className="mt-6"><h2 className="mb-3 text-lg font-semibold">By person</h2>
          <ul className="space-y-2 lg:hidden">{active.map((p) => <li key={p.id} className="card p-3"><Link href={p.peer ? '#' : `/team/${p.id}`} className="font-semibold">{p.full_name}</Link>{p.peer && <span className="ml-2 text-xs text-muted">Other Manager</span>}
            <p className="mt-1 text-sm text-muted">Calls {p.calls} · Connected {p.connected} · Demos {p.demos} · Tasks {p.tasks_done} · Overdue {p.overdue} · Updates {rate(p.id)}</p></li>)}</ul>
          <div className="card overflow-x-auto max-lg:hidden"><table className="w-full text-left text-sm"><thead className="text-muted"><tr>{['Person', 'Calls', 'Connected', 'Connect %', 'Demos', 'Enrolled', 'Tasks done', 'Overdue', 'Open leads', 'Daily updates'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{active.map((p) => <tr key={p.id}><td className="px-3 py-2 font-medium">{p.peer ? p.full_name : <Link href={`/team/${p.id}`} className="hover:underline">{p.full_name}</Link>}</td>
              {[p.calls, p.connected, p.calls ? Math.round((p.connected / p.calls) * 100) + '%' : '—', p.demos, p.enrolled, p.tasks_done].map((x, i) => <td key={i} className="px-3 tabular-nums">{x}</td>)}
              <td className={`px-3 tabular-nums ${p.overdue ? 'font-semibold text-bad' : ''}`}>{p.overdue}</td><td className="px-3 tabular-nums">{p.open_leads}</td><td className="px-3 tabular-nums">{p.role === 'admin' ? '—' : rate(p.id)}</td></tr>)}</tbody></table></div>
        </section>
      )}
    </>
  )
}
