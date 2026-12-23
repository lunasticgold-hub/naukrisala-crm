'use client'

import { Columns3, Download, LayoutList, Plus, Search, Table2, Trash2, Upload, UserMinus, UserPlus, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { assignLeads, bulkStage, searchComments, setStage } from '@/lib/lead-actions'
import { CLOSED, dueState, SOURCES, STAGES, stageOf, type Lead, type Stage } from '@/lib/leads'
import { showPhone } from '@/lib/format'
import { Sheet, useToast } from './client'
import { DueText, LeadCard, PriorityTag, StagePill } from './lead-bits'
import { AddLead } from './lead-forms'
import { DeleteSheet } from './trash-ui'
import { Avatar, button, Empty, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string; is_active: boolean }
type View = 'list' | 'board' | 'table'
const FOLLOW = { overdue: 'Overdue follow-up', today: 'Due today', untouched: 'Not called yet', unassigned: 'Unassigned' }

export function LeadsView({ leads, people, courses, me }: { leads: Lead[]; people: Person[]; courses: string[]; me: { id: string; role: string } }) {
  const router = useRouter(); const toast = useToast(); const [busy, start] = useTransition()
  const boss = me.role !== 'caller'; const admin = me.role === 'admin' // only the Admin sees unassigned leads
  const name = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.full_name])), [people])
  const [q, setQ] = useState(''); const [f, setF] = useState<Record<string, string>>({ show: 'open' })
  const [view, setView] = useState<View>('list'); const [adding, setAdding] = useState(false); const [sel, setSel] = useState<string[]>([])
  useEffect(() => { try { const v = localStorage.getItem('crm-leads-view') as View; if (v) setView(v); else if (innerWidth >= 1024) setView('board') } catch {} }, [])
  const pick = (v: View) => { setView(v); try { localStorage.setItem('crm-leads-view', v) } catch {} }

  const [notes, setNotes] = useState<Record<string, string>>({}); const [del, setDel] = useState(false); const [assigning, setAssigning] = useState<Lead[] | null>(null)
  useEffect(() => { const s = q.trim(); if (s.length < 3) { setNotes({}); return } const t = setTimeout(() => void searchComments(s).then((r) => setNotes(Object.fromEntries(r.map((x) => [x.lead_id, x.note])))), 250); return () => clearTimeout(t) }, [q])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase(), digits = s.replace(/\D/g, '')
    return leads.filter((l) =>
      (!s || l.full_name.toLowerCase().includes(s) || (l.email ?? '').includes(s) || (digits.length >= 3 && l.mobile.includes(digits)) || Boolean(notes[l.id])) &&
      (f.show !== 'open' || !CLOSED.includes(l.stage)) && (!f.stage || l.stage === f.stage) && (!f.owner || (f.owner === 'none' ? !l.owner_id : l.owner_id === f.owner)) &&
      (!f.source || l.source === f.source) && (!f.course || l.course === f.course) && (!f.priority || l.priority === f.priority) &&
      (!f.follow || (f.follow === 'overdue' ? dueState(l.next_follow_up_at) === 'overdue' : f.follow === 'today' ? dueState(l.next_follow_up_at) === 'today' : f.follow === 'untouched' ? l.attempts === 0 : !l.owner_id)))
  }, [leads, q, f, notes])
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))
  const chips = Object.entries(f).filter(([k, v]) => v && !(k === 'show' && v === 'open'))
  const team = people.filter((p) => p.is_active && (p.id === me.id || p.role !== 'admin' || me.role === 'admin'))
  const waiting = leads.filter((l) => !l.owner_id && !CLOSED.includes(l.stage)); const unassigned = waiting.length
  const onAssign = boss ? (l: Lead) => setAssigning([l]) : undefined
  const run = (fn: () => Promise<unknown>) => start(async () => { const r = await fn(); toast(r as never); setSel([]); router.refresh() })
  const exportCsv = () => {
    const cols = ['full_name', 'mobile', 'email', 'city', 'course', 'source', 'priority', 'stage', 'owner', 'next_follow_up_at', 'attempts', 'created_at']
    const rows = list.map((l) => cols.map((c) => c === 'owner' ? name[l.owner_id ?? ''] ?? '' : c === 'stage' ? stageOf(l.stage).label : String((l as Record<string, unknown>)[c] ?? '')))
    const csv = [cols, ...rows].map((r) => r.map((v) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `naukrisala-leads-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">Leads <span className="text-base font-medium text-muted">{list.length}</span></h1>
        {boss && <Link href="/leads/import" className={button('secondary', 'sm') + ' max-sm:hidden'}><Upload size={18} /> Import</Link>}
        <button onClick={exportCsv} className={button('secondary', 'sm') + ' max-sm:hidden'}><Download size={18} /> Export</button>
        {admin && unassigned > 0 && <button onClick={() => setAssigning(waiting)} className={button('secondary', 'sm')}><UserPlus size={18} /> Assign leads</button>}
        <button onClick={() => setAdding(true)} className={button('primary', 'sm')}><Plus size={18} /> Add lead</button>
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1 basis-60"><Search size={18} className="pointer-events-none absolute left-3 top-3.5 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email or call comment" aria-label="Search leads" className={inputClass + ' pl-10'} /></label>
        <div className="flex rounded-[10px] border border-line bg-surface p-1" role="group" aria-label="View">
          {([['list', LayoutList, 'List'], ['board', Columns3, 'Board'], ['table', Table2, 'Table']] as const).map(([v, Icon, l]) => (
            <button key={v} onClick={() => pick(v)} aria-pressed={view === v} title={l} className={`flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${view === v ? 'bg-tint text-blue-text' : 'text-muted'} ${v === 'table' ? 'max-lg:hidden' : ''}`}><Icon size={18} /><span className="max-sm:sr-only">{l}</span></button>
          ))}
        </div>
      </div>
      <div className="scrollbar-none -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Filter label="Show" value={f.show} on={(v) => set('show', v)} opts={[['open', 'Open leads'], ['', 'All leads']]} />
        <Filter label="Stage" value={f.stage} on={(v) => set('stage', v)} opts={[['', 'Any stage'], ...STAGES.map((s) => [s.key, s.label] as [string, string])]} />
        <Filter label="Follow-up" value={f.follow} on={(v) => set('follow', v)} opts={[['', 'Any follow-up'], ...Object.entries(FOLLOW).filter(([k]) => admin || k !== 'unassigned')]} />
        {boss && <Filter label="Owner" value={f.owner} on={(v) => set('owner', v)} opts={[['', 'Anyone'], ...(admin ? [['none', 'Unassigned'] as [string, string]] : []), ...people.map((p) => [p.id, p.full_name] as [string, string])]} />}
        <Filter label="Course" value={f.course} on={(v) => set('course', v)} opts={[['', 'Any course'], ...courses.map((c) => [c, c] as [string, string])]} />
        <Filter label="Source" value={f.source} on={(v) => set('source', v)} opts={[['', 'Any source'], ...SOURCES.map((s) => [s, s] as [string, string])]} />
        <Filter label="Priority" value={f.priority} on={(v) => set('priority', v)} opts={[['', 'Any priority'], ['hot', 'Hot'], ['warm', 'Warm'], ['cold', 'Cold']]} />
        {chips.length > 0 && <button onClick={() => setF({ show: 'open' })} className="flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-semibold text-blue-text"><X size={16} /> Clear</button>}
      </div>
      {admin && unassigned > 0 && (
        <button onClick={() => setAssigning(waiting)} className="mb-3 flex w-full items-center gap-2 rounded-xl bg-warn-bg px-4 py-3 text-left text-sm font-semibold text-warn">{unassigned} unassigned lead{unassigned === 1 ? '' : 's'}. Tap to assign.</button>
      )}
      {boss && sel.length > 0 && (
        <div className="sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-ink p-2 pl-4 text-bg">
          <span className="mr-auto text-sm font-semibold">{sel.length} selected</span>
          <select aria-label="Assign selected to" disabled={busy} defaultValue="" onChange={(e) => e.target.value && run(() => assignLeads(sel, e.target.value === 'none' ? null : e.target.value))} className="h-10 rounded-lg bg-surface px-2 text-sm text-ink">
            <option value="" disabled>Assign to...</option>{team.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}{admin && <option value="none">Unassigned</option>}</select>
          <select aria-label="Move selected to stage" disabled={busy} defaultValue="" onChange={(e) => e.target.value && run(() => bulkStage(sel, e.target.value as Stage))} className="h-10 rounded-lg bg-surface px-2 text-sm text-ink">
            <option value="" disabled>Move to...</option>{STAGES.filter((s) => s.key !== 'lost' && s.key !== 'not_interested').map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
          <button disabled={busy} onClick={() => setDel(true)} className="flex h-10 items-center gap-1.5 rounded-lg bg-surface px-3 text-sm font-semibold text-bad"><Trash2 size={16} /> Delete</button>
          <button onClick={() => setSel([])} aria-label="Clear selection" className="flex size-10 items-center justify-center"><X size={18} /></button>
        </div>
      )}

      {!list.length ? (
        <Empty icon={<Search size={24} />} title={leads.length ? 'No leads match' : 'No leads yet'} text={leads.length ? 'Try clearing a filter or searching with fewer letters.' : 'Add your first lead, or import a list.'} />
      ) : view === 'board' ? (
        <Board list={list} name={name} notes={notes} onAssign={onAssign} onMove={(id, s) => start(async () => { const r = await setStage(id, s); toast(r); router.refresh() })} />
      ) : view === 'table' ? (
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted"><tr>{boss && <th className="w-10 px-3"><span className="sr-only">Select</span></th>}{['Name', 'Phone', 'Course', 'Stage', 'Owner', 'Follow-up', 'Calls', 'Source'].map((h) => <th key={h} className="px-3 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {list.slice(0, 500).map((l) => (
                <tr key={l.id} className="hover:bg-tint/40">
                  {boss && <td className="px-3"><input type="checkbox" aria-label={`Select ${l.full_name}`} checked={sel.includes(l.id)} onChange={(e) => setSel(e.target.checked ? [...sel, l.id] : sel.filter((x) => x !== l.id))} className="size-5" /></td>}
                  <td className="px-3 py-2.5"><Link href={`/leads/${l.id}`} className="font-semibold text-blue-text hover:underline">{l.full_name}</Link><div><PriorityTag p={l.priority} /></div>{notes[l.id] && <p className="max-w-xs truncate text-xs italic text-muted">“{notes[l.id]}”</p>}</td>
                  <td className="whitespace-nowrap px-3"><a href={`tel:${l.mobile}`} className="hover:underline">{showPhone(l.mobile)}</a></td>
                  <td className="px-3">{l.course}</td><td className="px-3"><StagePill stage={l.stage} /></td>
                  <td className="px-3">{l.owner_id ? <span className="flex items-center gap-1.5"><Avatar name={name[l.owner_id] ?? '?'} size={24} />{name[l.owner_id]}</span> : onAssign ? <button onClick={() => onAssign(l)} className={button('secondary', 'sm')}><UserPlus size={16} /> Assign</button> : <span className="font-semibold text-warn">Unassigned</span>}</td>
                  <td className="px-3"><DueText iso={l.next_follow_up_at} prefix="Due" /></td><td className="px-3 tabular-nums">{l.attempts}</td><td className="px-3">{l.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {list.slice(0, 300).map((l) => (
            <li key={l.id} className="relative">
              {boss && <input type="checkbox" aria-label={`Select ${l.full_name}`} checked={sel.includes(l.id)} onChange={(e) => setSel(e.target.checked ? [...sel, l.id] : sel.filter((x) => x !== l.id))} className="absolute -left-1 -top-1 z-20 size-5" />}
              <LeadCard lead={l} owner={l.owner_id ? name[l.owner_id] : undefined} onAssign={onAssign} />
              {notes[l.id] && <p className="mt-1 line-clamp-2 px-1 text-sm italic text-muted">Call comment: “{notes[l.id]}”</p>}
            </li>
          ))}
        </ul>
      )}
      {list.length > 300 && view === 'list' && <p className="mt-3 text-center text-sm text-muted">Showing 300 of {list.length}. Search or filter to narrow down.</p>}
      {del && <DeleteSheet kind="lead" ids={sel} what={sel.slice(0, 4).map((id) => leads.find((l) => l.id === id)?.full_name.replace('[Sample] ', '')).join(', ') + (sel.length > 4 ? ` and ${sel.length - 4} more` : '')} onClose={() => setDel(false)} onDone={() => { setDel(false); setSel([]); router.refresh() }} />}
      {assigning && <AssignSheet leads={assigning} team={team} now={assigning.length === 1 && assigning[0].owner_id ? name[assigning[0].owner_id] ?? 'Someone' : null} canFree={admin} onClose={() => setAssigning(null)} onDone={() => { setAssigning(null); router.refresh() }} />}
      {adding && <AddLead courses={courses} people={me.role === 'manager' ? team.filter((p) => p.id !== me.id) : team} canAssign={boss} manager={me.role === 'manager'} onClose={() => setAdding(false)} />}
    </>
  )
}

function Filter({ label, value, on, opts }: { label: string; value?: string; on: (v: string) => void; opts: [string, string][] }) {
  return (
    <select aria-label={label} value={value ?? ''} onChange={(e) => on(e.target.value)}
      className={`h-10 shrink-0 rounded-full border px-3 pr-8 text-sm font-medium ${value && !(label === 'Show' && value === 'open') ? 'border-blue bg-tint text-blue-text' : 'border-line bg-surface'}`}>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )
}

function Board({ list, name, notes, onMove, onAssign }: { onAssign?: (l: Lead) => void; list: Lead[]; name: Record<string, string>; notes: Record<string, string>; onMove: (id: string, s: Stage) => void }) {
  const cols = STAGES.filter((s) => s.open || list.some((l) => l.stage === s.key))
  const [tab, setTab] = useState<Stage>(cols[0]?.key ?? 'new')
  const [over, setOver] = useState<Stage | null>(null)
  return (
    <>
      <div className="scrollbar-none -mx-4 mb-3 flex gap-1 overflow-x-auto px-4 lg:hidden">
        {cols.map((c) => <button key={c.key} onClick={() => setTab(c.key)} aria-pressed={tab === c.key} className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${tab === c.key ? 'bg-blue text-on-blue' : 'bg-surface text-muted'}`}>{c.label} {list.filter((l) => l.stage === c.key).length}</button>)}
      </div>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6">
        {cols.map((c) => {
          const items = list.filter((l) => l.stage === c.key)
          return (
            <section key={c.key} aria-label={c.label} onDragOver={(e) => { e.preventDefault(); setOver(c.key) }} onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/lead'); if (id && list.find((l) => l.id === id)?.stage !== c.key) onMove(id, c.key) }}
              className={`w-full shrink-0 rounded-xl p-2 lg:w-72 ${over === c.key ? 'bg-tint ring-2 ring-blue' : 'bg-line/40'} ${tab === c.key ? '' : 'max-lg:hidden'}`}>
              <h2 className="flex items-center justify-between px-1.5 pb-2 pt-1 text-sm font-semibold"><span className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${c.cls}`} />{c.label}</span><span className="text-muted">{items.length}</span></h2>
              <ul className="space-y-2">
                {items.slice(0, 100).map((l) => (
                  <li key={l.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/lead', l.id)} className="cursor-grab active:cursor-grabbing">
                    <LeadCard lead={l} owner={l.owner_id ? name[l.owner_id] : undefined} onAssign={onAssign} compact />
                    {notes[l.id] && <p className="mt-1 line-clamp-2 px-1 text-sm italic text-muted">Call comment: “{notes[l.id]}”</p>}
                    <select aria-label={`Move ${l.full_name} to`} value={l.stage} onChange={(e) => onMove(l.id, e.target.value as Stage)} className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-2 text-sm lg:hidden">
                      {STAGES.filter((s) => s.key !== 'lost' && s.key !== 'not_interested').map((s) => <option key={s.key} value={s.key}>Move to {s.label}</option>)}
                    </select>
                  </li>
                ))}
                {!items.length && <li className="px-2 py-6 text-center text-sm text-muted">No leads here</li>}
              </ul>
            </section>
          )
        })}
      </div>
    </>
  )
}

/** One lead: tap a person. Several leads: tick the leads, choose a person, assign. */
function AssignSheet({ leads, team, now, canFree, onClose, onDone }: { leads: Lead[]; team: Person[]; now: string | null; canFree: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [busy, start] = useTransition(); const one = leads.length === 1 ? leads[0] : null
  const [ids, setIds] = useState<string[]>(one ? [one.id] : []); const [who, setWho] = useState('')
  const go = (to: string | null) => start(async () => { const r = await assignLeads(ids, to); toast(r); if (r.ok) onDone() })
  const clean = (n: string) => n.replace('[Sample] ', '')
  if (one) return (
    <Sheet title={now ? `Change who has ${clean(one.full_name)}` : `Assign ${clean(one.full_name)}`} onClose={onClose}>
      {now && <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-line p-3"><Avatar name={now} size={34} /><span className="mr-auto text-sm">Now with<b className="block text-base">{now}</b></span>{canFree && <button disabled={busy} onClick={() => go(null)} className={button('danger', 'sm')}><UserMinus size={16} /> Unassign</button>}</div>}
      <p className="mb-2 text-sm text-muted">Only the person you choose can open this lead, along with their manager and Admin.</p>
      <ul className="divide-y divide-line">{team.filter((p) => p.id !== one.owner_id).map((p) => <li key={p.id}><button disabled={busy} onClick={() => go(p.id)} className="flex min-h-14 w-full items-center gap-3 text-left font-medium hover:bg-tint/60"><Avatar name={p.full_name} size={34} />{p.full_name}</button></li>)}</ul>
    </Sheet>
  )
  return (
    <Sheet title="Assign leads" onClose={onClose}>
      <label className="flex min-h-11 items-center gap-3 border-b border-line pb-2 text-sm font-semibold"><input type="checkbox" checked={ids.length === leads.length} onChange={(e) => setIds(e.target.checked ? leads.map((l) => l.id) : [])} className="size-5" /> Select all {leads.length}</label>
      <ul className="max-h-[42dvh] divide-y divide-line overflow-y-auto">{leads.map((l) => <li key={l.id}><label className="flex min-h-14 cursor-pointer items-center gap-3 py-1.5"><input type="checkbox" checked={ids.includes(l.id)} onChange={(e) => setIds(e.target.checked ? [...ids, l.id] : ids.filter((x) => x !== l.id))} className="size-5 shrink-0" /><span className="min-w-0"><span className="block truncate font-medium">{clean(l.full_name)}</span><span className="block truncate text-sm text-muted">{l.course ?? 'No course'} · {l.source}</span></span></label></li>)}</ul>
      <div className="mt-3 space-y-3 border-t border-line pt-3">
        <label className="block text-sm font-semibold">Give to<select value={who} onChange={(e) => setWho(e.target.value)} className={inputClass + ' mt-1.5'}><option value="" disabled>Choose a person</option>{team.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
        <button disabled={busy || !ids.length || !who} onClick={() => go(who)} className={button('primary') + ' w-full'}>{busy ? 'Assigning...' : ids.length ? `Assign ${ids.length} lead${ids.length === 1 ? '' : 's'}` : 'Choose leads'}</button>
        <p className="text-sm text-muted">Only the person you choose can open these leads, along with their manager and Admin.</p>
      </div>
    </Sheet>
  )
}
