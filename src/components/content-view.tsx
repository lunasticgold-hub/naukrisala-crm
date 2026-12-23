'use client'

import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clapperboard, ExternalLink, HardDrive, Library, ListTodo, Plus, Search } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { freeSpace } from '@/lib/content-actions'
import { FORMATS, isOverdue, mb, nextStep, OPEN, PRIORITY, type CRole, type Item } from '@/lib/content'
import { shortWhen } from '@/lib/leads'
import { useToast } from './client'
import { AssignSheet, type Maker } from './content-assign'
import { Due, FormatIcon, StatusPill } from './content-bits'
import { contentDays, DAY, DayList } from './content-days'
import { button, Empty, inputClass } from './ui'

type Names = Record<string, string>
type Me = { id: string; crole: CRole }
const first = (s?: string) => s?.split(' ')[0] ?? ''
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 10)
const HEAD: Record<CRole, [string, string]> = { creator: ['My content', 'Your topics, drafts and feedback.'], production: ['Production review', 'Assign topics, check production and plan posting.'], final: ['Final review', 'Check claims and give final approval.'] }
type Tab = 'work' | 'calendar' | 'library'

export function ContentView({ items, me, names, roles, makers, courses, storage, tab: start }: { items: Item[]; me: Me; names: Names; roles: { production: string; final: string }; makers: Maker[]; courses: string[]; storage: { used: number; cap: number; old: number } | null; tab: Tab }) {
  const [tab, setTab] = useState<Tab>(start); const [adding, setAdding] = useState(false); const boss = me.crole !== 'creator'
  const step = (i: Item) => nextStep(i, me, { owner: first(names[i.owner_id]) || 'Creator', ...roles })
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="mr-auto min-w-0"><h1 className="text-[22px] font-bold tracking-tight sm:text-2xl">{HEAD[me.crole][0]}</h1><p className="text-sm text-muted">{HEAD[me.crole][1]}</p></div>
        {boss && <button onClick={() => setAdding(true)} className={button('primary', 'sm')}><Plus size={18} /> Assign content</button>}
      </div>
      <div role="tablist" aria-label="Content Studio" className="mb-4 flex rounded-[10px] border border-line bg-surface p-1">
        {([['work', boss ? 'Review queue' : 'My work', ListTodo], ['calendar', 'Calendar', CalendarDays], ['library', 'Library', Library]] as const).map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); history.replaceState(null, '', k === 'work' ? '/content' : `/content?tab=${k}`) }} className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold ${tab === k ? 'bg-tint text-blue-text' : 'text-muted'}`}><I size={16} className="max-sm:hidden" /> {l}</button>)}
      </div>
      {tab === 'work' ? (boss ? <Queue items={items} me={me} names={names} step={step} /> : <Mine items={items} step={step} />) : tab === 'calendar' ? <ContentCalendar items={items} /> : <LibraryTab items={items} names={names} storage={storage} admin={me.crole === 'final'} />}
      {adding && <AssignSheet makers={makers} courses={courses} items={items} onClose={() => setAdding(false)} />}
    </>
  )
}

function Row({ i, step, owner }: { i: Item; step: ReturnType<typeof nextStep>; owner?: string }) {
  return (
    <li><Link href={`/content/${i.id}`} className={`card flex items-start gap-3 p-3.5 hover:border-blue ${isOverdue(i) ? 'border-l-4 border-l-bad' : step.mine ? 'border-l-4 border-l-blue' : ''}`}>
      <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-tint text-blue-text"><FormatIcon f={i.format} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1"><span className="min-w-0 break-words font-semibold">{i.title}</span><StatusPill s={i.status} /></span>
        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted">
          <span>{FORMATS[i.format]}, {i.platform}</span>{owner && <span>· {owner}</span>}{i.current_version > 0 && <span>· Version {i.current_version}</span>}
          {OPEN.includes(i.status) ? <span>· <Due i={i} /></span> : i.status === 'published' && i.published_at ? <span>· Posted {shortWhen(i.published_at)}</span> : i.publish_at && <span>· Posting {shortWhen(i.publish_at)}</span>}
          {(i.priority === 'urgent' || i.priority === 'high') && <span className="font-semibold text-bad">· {PRIORITY[i.priority]}</span>}
        </span>
        {step.who && <span className={`mt-1 block text-sm ${step.mine ? 'font-semibold text-blue-text' : 'text-muted'}`}>{step.who} {step.text}</span>}
      </span>
    </Link></li>
  )
}

function Mine({ items, step }: { items: Item[]; step: (i: Item) => ReturnType<typeof nextStep> }) {
  const by = (f: (i: Item) => boolean) => items.filter(f).sort((a, b) => a.due_at.localeCompare(b.due_at))
  const groups: [string, Item[]][] = [['Changes to make', by((i) => i.status === 'changes_requested')], ['New topics', by((i) => i.status === 'assigned')], ['Drafts', by((i) => i.status === 'in_progress')], ['In review', by((i) => ['submitted', 'production_approved'].includes(i.status))], ['Approved', by((i) => ['final_approved', 'scheduled'].includes(i.status))], ['Published', by((i) => i.status === 'published').reverse().slice(0, 10)]]
  if (!items.length) return <Empty icon={<Clapperboard size={24} />} title="No topics yet" text="When Tanisha or Abhigyan gives you a topic, it appears here and you get a notification." />
  return <div className="space-y-6">{groups.filter(([, l]) => l.length).map(([t, l]) => <section key={t}><h2 className="mb-2 font-semibold">{t} <span className="text-sm font-normal text-muted">{l.length}</span></h2><ul className="space-y-2">{l.map((i) => <Row key={i.id} i={i} step={step(i)} />)}</ul></section>)}</div>
}

function Queue({ items, me, names, step }: { items: Item[]; me: Me; names: Names; step: (i: Item) => ReturnType<typeof nextStep> }) {
  const wait = me.crole === 'final' ? 'production_approved' : 'submitted'
  const F: [string, string, (i: Item) => boolean][] = [['mine', 'Awaiting my review', (i) => i.status === wait], ['review', 'All in review', (i) => i.status === 'submitted' || i.status === 'production_approved'], ['making', 'Being made', (i) => i.status === 'assigned' || i.status === 'in_progress'], ['changes', 'Changes requested', (i) => i.status === 'changes_requested'], ['overdue', 'Overdue', isOverdue], ['approved', 'Approved', (i) => i.status === 'final_approved' || i.status === 'scheduled'], ['published', 'Published', (i) => i.status === 'published'], ['cancelled', 'Cancelled', (i) => i.status === 'cancelled']]
  const [f, setF] = useState(() => (items.some(F[0][2]) ? 'mine' : items.some(F[1][2]) ? 'review' : 'making'))
  const rank = { urgent: 0, high: 1, normal: 2, low: 3 }
  const cur = F.find((x) => x[0] === f)!; const list = items.filter(cur[2]).sort((a, b) => (f === 'published' ? (b.published_at ?? '').localeCompare(a.published_at ?? '') : rank[a.priority] - rank[b.priority] || a.due_at.localeCompare(b.due_at)))
  return (
    <>
      <div className="scrollbar-none -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        {F.map(([k, l, t]) => { const n = items.filter(t).length; return (k !== 'cancelled' || n > 0) && <button key={k} onClick={() => setF(k)} aria-pressed={f === k} className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold ${f === k ? 'bg-blue text-on-blue' : 'border border-line bg-surface'} ${k === 'overdue' && n > 0 && f !== k ? '!text-bad' : ''}`}>{l} {n}</button> })}
      </div>
      {list.length ? <ul className="space-y-2">{list.map((i) => <Row key={i.id} i={i} step={step(i)} owner={first(names[i.owner_id])} />)}</ul>
        : <Empty icon={<CheckCircle2 size={24} />} title={f === 'mine' ? 'Nothing waiting for you' : 'Nothing here'} text={!items.length ? 'Tap Assign content to give the first topic.' : f === 'mine' && me.crole === 'final' ? 'Versions come here after Tanisha approves production. You can open any submitted version under All in review.' : 'Choose another filter above.'} />}
    </>
  )
}

function ContentCalendar({ items }: { items: Item[] }) {
  const today = istDay(new Date().toISOString()); const [month, setMonth] = useState(today.slice(0, 7)); const days = useMemo(() => contentDays(items), [items])
  const [y, m] = month.split('-').map(Number); const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const move = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)) }
  const here = days.filter((d) => istDay(d.at).startsWith(month)); const on = (n: number) => here.filter((d) => istDay(d.at) === `${month}-${String(n).padStart(2, '0')}`)
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2"><button aria-label="Previous month" onClick={() => move(-1)} className={button('secondary', 'sm') + ' !px-2.5'}><ChevronLeft size={18} /></button>
        <h2 className="min-w-36 text-center font-semibold">{new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2><button aria-label="Next month" onClick={() => move(1)} className={button('secondary', 'sm') + ' !px-2.5'}><ChevronRight size={18} /></button>
        <span className="flex flex-wrap gap-2 sm:ml-auto">{Object.values(DAY).map((k) => <span key={k.label} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${k.cls}`}><k.Icon size={14} /> {k.label}</span>)}</span></div>
      <div className="sm:hidden">{here.length ? <DayList days={here} /> : <Empty icon={<CalendarDays size={24} />} title="Nothing this month" text="Deadlines and planned posting dates show here." />}</div>
      <div className="hidden overflow-hidden rounded-xl border border-line bg-surface sm:block">
        <div className="grid grid-cols-7 border-b border-line text-center text-xs font-semibold text-muted">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="py-2">{d}</span>)}</div>
        <div className="grid grid-cols-7">{Array.from({ length: Math.ceil((lead + count) / 7) * 7 }, (_, x) => x - lead + 1).map((n, x) => <div key={x} className={`min-h-24 min-w-0 border-b border-r border-line p-1.5 [&:nth-child(7n)]:border-r-0 ${n < 1 || n > count ? 'bg-bg' : ''}`}>
          {n >= 1 && n <= count && <><span className={`inline-flex size-6 items-center justify-center rounded-full text-xs ${`${month}-${String(n).padStart(2, '0')}` === today ? 'bg-blue font-bold text-on-blue' : 'text-muted'}`}>{n}</span>
            {on(n).map((d) => { const k = DAY[d.kind]; return <Link key={d.i.id + d.kind} href={`/content/${d.i.id}`} title={`${k.label}: ${d.i.title}, ${shortWhen(d.at)}`} className={`mt-1 flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium ${k.cls}`}><k.Icon size={12} className="shrink-0" aria-label={k.label} /><span className="truncate">{d.i.title}</span></Link> })}</>}</div>)}</div>
      </div>
    </>
  )
}

function LibraryTab({ items, names, storage, admin }: { items: Item[]; names: Names; storage: { used: number; cap: number; old: number } | null; admin: boolean }) {
  const [q, setQ] = useState(''); const [fmt, setFmt] = useState(''); const [plat, setPlat] = useState(''); const [vis, setVis] = useState(''); const [live, setLive] = useState(false); const toast = useToast(); const router = useRouter(); const [busy, go] = useTransition()
  const all = items.filter((i) => i.status !== 'cancelled'); const uses = useMemo(() => all.reduce<Record<string, number>>((g, i) => { const k = i.visual?.trim().toLowerCase(); if (k) g[k] = (g[k] ?? 0) + 1; return g }, {}), [all])
  const s = q.trim().toLowerCase()
  const list = all.filter((i) => (!fmt || i.format === fmt) && (!plat || (i.published_platform ?? i.platform) === plat) && (!vis || i.visual?.trim().toLowerCase() === vis) && (!live || i.status === 'published') && (!s || [i.title, i.hook, i.visual, i.course, i.campaign, i.platform, i.published_url].some((x) => x?.toLowerCase().includes(s)))).sort((a, b) => (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at))
  const sel = inputClass + ' h-11 w-auto min-w-32 flex-1 text-sm sm:flex-none'
  const many = Object.entries(uses).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 8)
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <label className="relative w-full sm:w-72"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Topic, hook, visual, course…" aria-label="Search the library" className={inputClass + ' h-11 pl-10 text-sm'} /></label>
        <select value={fmt} onChange={(e) => setFmt(e.target.value)} aria-label="Type" className={sel}><option value="">All types</option>{Object.entries(FORMATS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={plat} onChange={(e) => setPlat(e.target.value)} aria-label="Platform" className={sel}><option value="">All platforms</option>{[...new Set(all.map((i) => i.published_platform ?? i.platform))].map((p) => <option key={p}>{p}</option>)}</select>
        <label className="flex h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="size-5" /> Published only</label>
      </div>
      {many.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Used most:</span>{many.map(([k, n]) => <button key={k} aria-pressed={vis === k} onClick={() => setVis(vis === k ? '' : k)} className={`min-h-9 rounded-full border px-3 ${vis === k ? 'border-blue bg-tint font-semibold text-blue-text' : 'border-line bg-surface'}`}>{k} × {n}</button>)}</div>}
      {!list.length ? <Empty icon={<Library size={24} />} title="Nothing found" text={all.length ? 'Change the search or the filters.' : 'Every topic is kept here, with its hook, visual idea and live link.'} /> : (
        <ul className="card divide-y divide-line">{list.map((i) => <li key={i.id} className="flex items-start gap-3 p-3.5"><span className="mt-0.5 text-blue-text"><FormatIcon f={i.format} /></span>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1"><Link href={`/content/${i.id}`} className="min-w-0 break-words font-semibold hover:underline">{i.title}</Link><StatusPill s={i.status} /></div>
            {i.hook && <p className="mt-0.5 break-words text-sm">“{i.hook}”</p>}
            <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted"><span>{FORMATS[i.format]}, {i.published_platform ?? i.platform}</span>{names[i.owner_id] && <span>· {first(names[i.owner_id])}</span>}{i.course && <span>· {i.course}</span>}
              {i.visual && <span className={(uses[i.visual.trim().toLowerCase()] ?? 0) > 2 ? 'font-semibold text-warn' : ''}>· Visual: {i.visual}{uses[i.visual.trim().toLowerCase()] > 1 && ` (used ${uses[i.visual.trim().toLowerCase()]} times)`}</span>}{i.published_at && <span>· Posted {shortWhen(i.published_at)}</span>}</p>
            {i.published_url && <a href={i.published_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-blue-text"><ExternalLink size={14} /> Open live post</a>}</div></li>)}</ul>)}
      {storage && <section className="card mt-5 flex flex-wrap items-center gap-3 p-4 text-sm"><HardDrive size={20} className="text-blue-text" aria-hidden /><div className="min-w-0 flex-1 basis-60"><p className="font-semibold">Files: {mb(storage.used)} of 1 GB free space used</p>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full ${storage.used / storage.cap > 0.8 ? 'bg-bad' : 'bg-blue'}`} style={{ width: `${Math.max(1, Math.min(100, (storage.used / storage.cap) * 100))}%` }} /></div>
        <p className="mt-1 text-xs text-muted">{storage.used / storage.cap > 0.8 ? 'Almost full. ' : ''}Shared with task files and meeting recordings.</p></div>
        {admin && storage.old > 0 && <button disabled={busy} onClick={() => { if (confirm(`Remove ${mb(storage.old)} of old files? These are earlier versions of published posts, and files of cancelled topics. The published files, all text, comments and approvals stay. This cannot be undone.`)) go(async () => { toast(await freeSpace()); router.refresh() }) }} className={button('secondary', 'sm')}>Free {mb(storage.old)}</button>}</section>}
    </>
  )
}
