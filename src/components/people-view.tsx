'use client'

import { Search, Settings2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { roleName, type Dept, type Dir, type Line, type Placeholder, type Progress } from '@/lib/workspace'
import { DeptChip, RagDot } from './people-bits'
import { ProgressBoard } from './workspace-client'
import { Avatar, button, inputClass } from './ui'

type Th = { green_pct: number; amber_pct: number; red_overdue: number; overloaded: number }
const TABS = [['org', 'Org chart'], ['directory', 'Directory'], ['progress', 'Progress']] as const

export function PeopleView({ tab, people, progress, depts, lines, holders, me, range, th }: { tab: string; people: Dir[]; progress: Progress[]; depts: Dept[]; lines: Line[]; holders: Placeholder[]; me: { id: string; role: string }; range: string; th: Th }) {
  const router = useRouter()
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">People</h1>
        {me.role === 'admin' && <Link href="/settings/organisation" className={button('secondary', 'sm')}><Settings2 size={18} /> Edit hierarchy</Link>}
      </div>
      <div role="tablist" className="mb-4 flex rounded-[10px] border border-line bg-surface p-1">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => router.push(`/people?tab=${k}`)} className={`h-10 flex-1 rounded-lg px-2 text-sm font-semibold ${tab === k ? 'bg-tint text-blue-text' : 'text-muted'}`}>{l}</button>)}
      </div>
      {tab === 'org' ? <OrgChart people={people} progress={progress} depts={depts} lines={lines} holders={holders} />
        : tab === 'directory' ? <Directory people={people} progress={progress} depts={depts} lines={lines} />
        : <ProgressBoard rows={progress} depts={depts} lines={lines} me={me} range={range} thresholds={th} />}
    </>
  )
}

function Directory({ people, progress, depts, lines }: { people: Dir[]; progress: Progress[]; depts: Dept[]; lines: Line[] }) {
  const [q, setQ] = useState(''); const [dept, setDept] = useState('')
  const pr = Object.fromEntries(progress.map((p) => [p.id, p])); const name = Object.fromEntries(people.map((p) => [p.id, p.full_name])); const dep = Object.fromEntries(depts.map((d) => [d.id, d]))
  const list = people.filter((p) => (!dept || p.departments.includes(dept)) && (!q.trim() || `${p.full_name} ${p.title ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())))
  return (
    <>
      <div className="mb-3 flex gap-2">
        <label className="relative flex-1"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or role" aria-label="Search people" className={inputClass + ' pl-10'} /></label>
        <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department" className={inputClass + ' w-auto max-w-40'}><option value="">All</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.short}</option>)}</select>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map((p) => {
        const s = pr[p.id]; const mgr = lines.filter((l) => l.user_id === p.id).sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
        return (
          <li key={p.id}><Link href={`/team/${p.id}`} className="card flex h-full gap-3 p-4 hover:border-blue">
            <Avatar name={p.full_name} size={44} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{p.full_name}</span>{s && <RagDot rag={s.rag} label={false} />}</span>
              <span className="block truncate text-sm text-muted">{p.title ?? roleName(p.role)}</span>
              <span className="mt-1.5 flex flex-wrap gap-1">{p.departments.map((d) => dep[d] && <DeptChip key={d} d={dep[d]} href={false} />)}</span>
              {mgr.length > 0 && <span className="mt-1.5 block text-xs text-muted">Reports to {mgr.map((l) => `${name[l.manager_id]?.split(' ')[0] ?? '—'}${l.line_type === 'dotted' ? ' (dotted)' : ''}`).join(' + ')}</span>}
              {s && <span className="mt-1 block text-xs">{s.done} done today · {p.role === 'admin' ? '' : s.update_today ? <span className="text-ok">update sent</span> : s.update_missing ? <span className="font-semibold text-bad">update missing</span> : <span className="text-muted">update not yet</span>}</span>}
            </span>
          </Link></li>)
      })}</ul>
      {!list.length && <p className="card p-5 text-sm text-muted">Nobody matches.</p>}
    </>
  )
}

type Node = { kind: 'person'; p: Dir; dual: boolean; others: string[]; dotted: string[]; children: Node[] } | { kind: 'holder'; h: Placeholder; dotted: string | null }
/** The hierarchy as cards: a person with two managers appears under both (marked "dual"); dotted lines show as "coordinates with". */
function OrgChart({ people, progress, depts, lines, holders }: { people: Dir[]; progress: Progress[]; depts: Dept[]; lines: Line[]; holders: Placeholder[] }) {
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name])); const pr = Object.fromEntries(progress.map((p) => [p.id, p])); const dep = Object.fromEntries(depts.map((d) => [d.id, d]))
  const tree = useMemo(() => {
    const solid = lines.filter((l) => l.line_type === 'solid' && name[l.user_id] && name[l.manager_id])
    const build = (id: string, seen: Set<string>): Node[] => {
      const kids: Node[] = solid.filter((l) => l.manager_id === id && !seen.has(l.user_id)).map((l) => {
        const p = people.find((x) => x.id === l.user_id)!; const mine = solid.filter((x) => x.user_id === p.id)
        return { kind: 'person' as const, p, dual: mine.length > 1, others: mine.filter((x) => x.manager_id !== id).map((x) => x.manager_id), dotted: lines.filter((x) => x.user_id === p.id && x.line_type === 'dotted').map((x) => x.manager_id), children: build(p.id, new Set([...seen, p.id])) }
      }).sort((a, b) => Number(a.dual) - Number(b.dual) || a.p.full_name.localeCompare(b.p.full_name))
      return [...kids, ...holders.filter((h) => h.manager_id === id).map((h) => ({ kind: 'holder' as const, h, dotted: h.dotted_manager_id }))]
    }
    const roots = people.filter((p) => !solid.some((l) => l.user_id === p.id))
    return roots.map((p) => ({ kind: 'person' as const, p, dual: false, others: [], dotted: [], children: build(p.id, new Set([p.id])) }))
  }, [people, lines, holders]) // eslint-disable-line react-hooks/exhaustive-deps
  const card = (n: Extract<Node, { kind: 'person' }>, top = false) => (
    <Link href={`/team/${n.p.id}`} className={`card flex items-center gap-3 p-3 hover:border-blue ${top ? 'border-blue' : ''}`}>
      <Avatar name={n.p.full_name} size={top ? 48 : 40} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span className="truncate font-semibold">{n.p.full_name}</span>{pr[n.p.id] && <RagDot rag={pr[n.p.id].rag} label={false} />}</span>
        <span className="block text-sm leading-snug text-muted">{n.p.title ?? roleName(n.p.role)}</span>
        <span className="mt-1 flex flex-wrap gap-1">
          {n.p.departments.map((d) => dep[d] && <DeptChip key={d} d={dep[d]} href={false} />)}
          {n.dual && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800 dark:bg-violet-950 dark:text-violet-200">Dual: also {n.others.map((o) => name[o]?.split(' ')[0]).join(', ')}</span>}
          {n.dotted.map((o) => <span key={o} className="rounded-full border border-dashed border-line px-2 py-0.5 text-xs font-medium text-muted">Coordinates with {name[o]?.split(' ')[0]}</span>)}
        </span>
      </span>
    </Link>
  )
  const holder = (n: Extract<Node, { kind: 'holder' }>) => (
    <div className="flex items-center gap-3 rounded-xl border-2 border-dashed border-line p-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-line/70 text-lg font-bold text-muted">?</span>
      <span className="min-w-0"><span className="block font-semibold">{n.h.label}</span><span className="block text-sm leading-snug text-muted">{n.h.description}</span>
        <span className="mt-1 flex flex-wrap gap-1"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${n.h.status === 'tbc' ? 'bg-warn-bg text-warn' : 'bg-tint text-blue-text'}`}>{n.h.status === 'tbc' ? 'Owner TBC' : 'Planned'}</span>
          {n.h.department_id && dep[n.h.department_id] && <DeptChip d={dep[n.h.department_id]} href={false} />}
          {n.dotted && <span className="rounded-full border border-dashed border-line px-2 py-0.5 text-xs font-medium text-muted">Coordinates with {name[n.dotted]?.split(' ')[0]}</span>}</span></span>
    </div>
  )
  const branch = (nodes: Node[]): React.ReactNode => (
    <ul className="space-y-3 border-l-2 border-line pl-4 sm:pl-5">{nodes.map((n, i) => (
      <li key={n.kind === 'person' ? n.p.id + i : n.h.id} className="relative before:absolute before:-left-4 before:top-7 before:h-0.5 before:w-4 before:bg-line sm:before:-left-5 sm:before:w-5">
        {n.kind === 'person' ? <>{card(n)}{n.children.length > 0 && !n.dual && <div className="mt-3">{branch(n.children)}</div>}</> : holder(n)}
      </li>))}</ul>
  )
  return (
    <div className="space-y-4">
      {tree.map((root) => <div key={root.p.id} className="space-y-3">{card(root, true)}{root.children.length > 0 && branch(root.children)}</div>)}
      <p className="text-xs text-muted">Solid lines = reports to. Someone with two managers appears under both. Dashed cards are planned roles. Status dots show today’s progress.</p>
    </div>
  )
}
