'use client'

import { Check, ChevronLeft, ClipboardPaste, ExternalLink, Link2, MessageCircle, RefreshCw, RotateCcw, Trash2, TriangleAlert, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { parsePhone, showPhone } from '@/lib/format'
import { ago, shortWhen } from '@/lib/leads'
import type { Result } from '@/lib/types'
import { waDelete, waDone, waFindLeads, waLink, waList, waMakeLead, waOpen, waPaste, waResort, waReview, type WaOpen, type WaRow } from '@/lib/wa-actions'
import { CATEGORY, classify, parsePaste, type Category, type Evidence } from '@/lib/wa-classify'
import { STATE, type Conn } from '@/lib/wa-connect'
import { Sheet, useToast } from './client'
import { Avatar, button, Empty, Field, Input, inputClass, Pill } from './ui'
import { WaReply } from './wa-reply'

type Me = { id: string; name: string; role: string }
const CATS = Object.keys(CATEGORY) as Category[]
const TONE: Record<Category, 'blue' | 'green' | 'amber' | 'grey'> = { admissions: 'blue', student: 'green', jobs: 'amber', partner: 'amber', unclear: 'grey' }
const SHORT: Record<Category, string> = { admissions: 'Admissions', student: 'Student support', jobs: 'Jobs', partner: 'Partners', unclear: 'Unclear' }
const DEPT: Partial<Record<Category, string>> = { student: 'Operations & Student Success', jobs: 'Placement', partner: 'HR & Onboarding', admissions: 'Calling & Admissions' }

export const From = ({ source }: { source: WaRow['source'] }) => <Pill tone={source === 'connected' ? 'green' : 'grey'}>{source === 'connected' ? 'Live WhatsApp' : 'Pasted chat'}</Pill>
const byQuote = (list: Evidence[]) => [...new Set(list.map((e) => e.quote))].map((quote) => ({ quote, why: [...new Set(list.filter((e) => e.quote === quote).map((e) => e.why))].join(', ') }))
const Why = ({ list }: { list: Evidence[] }) => list.length ? <ul className="space-y-1.5">{byQuote(list).map((e, i) => <li key={i} className="border-l-2 border-line pl-2.5 text-sm"><span className="break-words">“{e.quote}”</span> <span className="text-muted">· {e.why}</span></li>)}</ul> : <p className="text-sm text-muted">Nothing in the chat points to a category yet.</p>

/** One chat: what it says, why it was sorted this way, and what staff can do. */
export function WaPane({ id, me, onBack, onChange, onMoved, className = '' }: { id: string; me: Me; onBack?: () => void; onChange?: () => void; onMoved?: (id: string | null) => void; className?: string }) {
  const [c, setC] = useState<WaOpen | null | undefined>(undefined); const [cat, setCat] = useState<Category>('unclear'); const [course, setCourse] = useState('')
  const [sheet, setSheet] = useState<'lead' | 'link' | 'reply' | null>(null); const [busy, go] = useTransition(); const toast = useToast(); const box = useRef<HTMLDivElement>(null)
  const load = useCallback(async () => { const v = await waOpen(id); setC(v); if (v) { setCat(v.category); setCourse(v.course ?? '') } }, [id])
  useEffect(() => { void load() }, [load])
  const count = c?.msgs.length ?? 0
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight }, [count])
  const run = (fn: () => Promise<Result & { id?: string }>) => go(async () => { const r = await fn(); toast(r); if (r?.ok) { if (r.id && r.id !== id) onMoved?.(r.id); else await load(); onChange?.() } })
  if (c === undefined) return <p className={`p-6 text-center text-muted ${className}`}>Loading…</p>
  if (!c) return <p className={`p-6 text-center text-muted ${className}`}>This chat is not available to you, or it was deleted.</p>
  const changed = cat !== c.category || course !== (c.course ?? ''), toLead = c.needs_review && !changed && c.category === 'admissions' && !c.lead && Boolean(c.phone), staff = me.role !== 'caller', phone = c.phone && parsePhone(c.phone)
  return (
    <section aria-label={`WhatsApp chat with ${c.name}`} className={`flex min-w-0 flex-col ${className}`}>
      <header className="flex items-center gap-2 border-b border-line p-3">
        {onBack && <button onClick={onBack} aria-label="Back to chats" className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-tint lg:hidden"><ChevronLeft size={20} /></button>}
        <div className="mr-auto min-w-0"><p className="truncate font-semibold">{c.name}</p><p className="truncate text-xs text-muted">{c.phone ? showPhone(c.phone) : 'No phone number'}</p></div><span className="max-sm:hidden"><From source={c.source} /></span>
        <button disabled={busy} onClick={() => run(() => waDone(id, !c.done))} className={button('secondary', 'sm')}>{c.done ? <><RotateCcw size={16} /> Open again</> : <><Check size={16} /> Done</>}</button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[1fr_300px] lg:overflow-hidden">
        <div ref={box} className="space-y-2 bg-bg p-3 max-lg:max-h-80 max-lg:overflow-y-auto lg:min-h-0 lg:overflow-y-auto">
          {c.msgs.map((m) => (
            <div key={m.id} className={`flex ${m.direction === 'out' ? 'justify-end' : ''}`}><div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.direction === 'out' ? 'bg-blue text-on-blue' : 'bg-surface shadow-card'}`}>
              <p className="whitespace-pre-wrap break-words">{m.body}</p><p className="mt-1 text-right text-[11px] opacity-80">{m.direction === 'out' && (m.observed ? 'Seen from the Business App · ' : 'NaukriSala, from the pasted chat · ')}{shortWhen(m.sent_at)}</p></div></div>
          ))}
        </div>
        <div className="space-y-4 border-line p-4 max-lg:border-t lg:overflow-y-auto lg:border-l">
          {c.pending && <div role="status" className="rounded-xl bg-warn-bg p-3 text-sm"><p className="font-medium text-warn">Classification pending. The message is saved, but it is not sorted yet.</p>{c.can_sort && <button disabled={busy} onClick={() => run(() => waResort(id))} className={button('secondary', 'sm') + ' mt-2'}><RefreshCw size={16} /> Try again</button>}</div>}
          {c.needs_review && <p role="status" className="flex gap-2 rounded-xl bg-warn-bg p-3 text-sm font-medium text-warn"><TriangleAlert size={18} className="shrink-0" /> Needs review: {c.review_reason ?? 'please check'}.</p>}
          <div>
            <h3 className="mb-1 text-sm font-semibold">Why {c.classified_by === 'staff' ? 'the rules noted this' : `“${CATEGORY[c.category]}”`}</h3>
            {c.summary && <p className="mb-2 text-sm">{c.summary}</p>}<Why list={c.evidence} />
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-semibold">Category<select value={cat} onChange={(e) => setCat(e.target.value as Category)} className={inputClass + ' mt-1 !h-11 font-normal'}>{CATS.map((k) => <option key={k} value={k}>{CATEGORY[k]}</option>)}</select></label>
            {cat === 'admissions' && <label className="block text-sm font-semibold">Course asked about<select value={course} onChange={(e) => setCourse(e.target.value)} className={inputClass + ' mt-1 !h-11 font-normal'}><option value="">Not stated</option>{c.courses.map((x) => <option key={x}>{x}</option>)}</select></label>}
            {toLead && <button disabled={busy} onClick={() => setSheet('lead')} className={button('primary', 'sm') + ' w-full'}><UserPlus size={16} /> Yes, create the lead</button>}
            {(changed || c.needs_review || !c.category_locked) && <button disabled={busy} onClick={() => run(() => waReview(id, cat, cat === 'admissions' ? course : ''))} className={button((changed || c.needs_review) && !toLead ? 'primary' : 'secondary', 'sm') + ' w-full'}><Check size={16} /> {changed ? 'Save my correction' : 'This is right'}</button>}
            {c.category_locked && !changed && <p className="text-xs text-muted">Decided by staff. New messages will not change it.</p>}
            {DEPT[c.category] && !c.needs_review && <p className="text-xs text-muted">Sent to: {DEPT[c.category]}</p>}
          </div>
          <div className="space-y-2 border-t border-line pt-4">
            <h3 className="text-sm font-semibold">Lead</h3>
            {c.lead ? <Link href={`/leads/${c.lead.id}`} className="block rounded-xl border border-line p-3 text-sm hover:bg-tint/60"><b className="text-blue-text">{c.lead.full_name}</b><span className="block text-muted">{c.lead.course ?? 'No course'} · {c.owner ?? 'Unassigned'}</span></Link>
              : <><p className="text-sm text-muted">No lead linked.</p><button onClick={() => setSheet('lead')} className={button('secondary', 'sm') + ' w-full'}><UserPlus size={16} /> Create lead</button></>}
            <button onClick={() => setSheet('link')} className={button('ghost', 'sm') + ' w-full'}><Link2 size={16} /> {c.lead ? 'Wrong or duplicate lead?' : 'Link to an existing lead'}</button>
          </div>
          <div className="space-y-2 border-t border-line pt-4">
            {c.lead ? <button onClick={() => setSheet('reply')} className={button('primary') + ' w-full'}><MessageCircle size={18} /> Prepare reply</button>
              : phone ? <><a href={`https://api.whatsapp.com/send?phone=${phone.slice(1)}`} target="_blank" rel="noopener noreferrer" className={button('secondary') + ' w-full'}><ExternalLink size={18} /> Open chat in WhatsApp</a><p className="text-xs text-muted">Check that +91 81206 94235 is the active account. You write and send there.</p></> : <p className="text-sm text-muted">No phone number, so the chat can only be found in WhatsApp by hand.</p>}
            {staff && <button disabled={busy} onClick={() => { if (confirm('Delete this chat from the CRM for good? The lead and the chat in WhatsApp stay.')) go(async () => { const r = await waDelete(id); toast(r); if (r?.ok) { onMoved?.(null); onChange?.() } }) }} className={button('ghost', 'sm') + ' w-full !text-bad'}><Trash2 size={16} /> Delete chat from CRM</button>}
          </div>
        </div>
      </div>
      {sheet === 'lead' && <MakeLead c={c} onClose={() => setSheet(null)} onSave={(n, m) => run(async () => { const r = await waMakeLead(id, n, m); if (r?.ok) setSheet(null); return r })} busy={busy} />}
      {sheet === 'link' && <LinkLead c={c} canTrash={me.role === 'admin' || (staff && Boolean(c.lead?.owner_id))} busy={busy} onClose={() => setSheet(null)} onSave={(l, t) => run(async () => { const r = await waLink(id, l, t); if (r?.ok) setSheet(null); return r })} />}
      {sheet === 'reply' && c.lead && <WaReply lead={c.lead} templates={c.templates} me={me} suggest={c.category === 'admissions' && ['new', 'assigned'].includes(c.lead.stage) ? 'first_contact' : undefined} onClose={() => { setSheet(null); void load() }} />}
    </section>
  )
}
function MakeLead({ c, busy, onSave, onClose }: { c: WaOpen; busy: boolean; onSave: (name: string, mobile: string) => void; onClose: () => void }) {
  const [n, setN] = useState(c.name === c.phone || c.name === 'Unknown contact' ? '' : c.name); const [m, setM] = useState(c.phone ?? '')
  return <Sheet title="Create lead" onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(n, m) }}>
    <Field label="Name"><Input value={n} onChange={(e) => setN(e.target.value)} required maxLength={80} /></Field><Field label="Mobile (10 digits)"><Input value={m} onChange={(e) => setM(e.target.value)} inputMode="tel" required /></Field>
    <p className="text-sm text-muted">Source: WhatsApp. Course: {c.course ?? 'not stated'}. The chat becomes an admissions enquiry.</p>
    <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Saving...' : 'Create lead'}</button></form></Sheet>
}
function LinkLead({ c, canTrash, busy, onSave, onClose }: { c: WaOpen; canTrash: boolean; busy: boolean; onSave: (lead: string, trash: boolean) => void; onClose: () => void }) {
  const [q, setQ] = useState(c.phone ? c.phone.slice(-10) : ''); const [list, setList] = useState<Awaited<ReturnType<typeof waFindLeads>> | null>(null); const [trash, setTrash] = useState(false)
  useEffect(() => { let on = true; const t = setTimeout(async () => { const r = await waFindLeads(q); if (on) setList(r) }, 350); return () => { on = false; clearTimeout(t) } }, [q])
  const shown = (list ?? []).filter((l) => l.id !== c.lead?.id)
  return <Sheet title={c.lead ? 'Choose the right lead' : 'Link to an existing lead'} onClose={onClose}><div className="space-y-4">
    {c.lead && <p className="text-sm">Now linked to <b>{c.lead.full_name}</b>.</p>}
    <Field label="Search by name or number"><Input value={q} onChange={(e) => setQ(e.target.value)} data-focus /></Field>
    {c.lead && canTrash && <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" checked={trash} onChange={(e) => setTrash(e.target.checked)} className="size-5 shrink-0" /> {c.lead.full_name} is a duplicate. Move it to Trash (30 days)</label>}
    <ul className="divide-y divide-line">{shown.map((l) => <li key={l.id}><button disabled={busy} onClick={() => onSave(l.id, trash)} className="flex min-h-14 w-full items-center gap-3 text-left"><Avatar name={l.full_name} size={34} /><span className="min-w-0"><b className="block truncate">{l.full_name}</b><span className="text-sm text-muted">{showPhone(l.mobile)} · {l.course ?? 'No course'}</span></span></button></li>)}</ul>
    {list && !shown.length && <p className="text-sm text-muted">{q.trim().length < 3 ? 'Type at least 3 letters or 4 digits.' : 'No other lead found.'}</p>}
  </div></Sheet>
}

export function PasteChat({ courses, onClose, onSaved }: { courses: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [text, setText] = useState(''); const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [who, setWho] = useState<string | null>(null); const [cat, setCat] = useState<Category | ''>(''); const [course, setCourse] = useState<string | null>(null)
  const [busy, go] = useTransition(); const toast = useToast(); const [err, setErr] = useState<Result>(null)
  const msgs = useMemo(() => parsePaste(text), [text]); const people = [...new Set(msgs.map((m) => m.sender).filter(Boolean))]
  const guess = people.find((p) => !/naukri ?sala|^you$/i.test(p)) ?? '', lead = who !== null && people.includes(who) ? who : guess
  const rows = msgs.map((m) => ({ ...m, direction: (m.sender && m.sender !== lead ? 'out' : 'in') as 'in' | 'out' })), r = useMemo(() => classify(rows, { courses }), [text, lead, courses]) // eslint-disable-line react-hooks/exhaustive-deps
  const autoPhone = parsePhone(lead) ?? '', nm = name || (autoPhone ? '' : lead), ph = phone || autoPhone, c = cat || r.category, crs = course ?? r.course ?? ''
  const save = () => go(async () => { const x = await waPaste({ name: nm, phone: ph, messages: rows, ...(cat || course !== null ? { category: c, course: c === 'admissions' ? crs : '' } : {}) }); setErr(x); if (x?.ok) { toast(x); onSaved(x.id!) } })
  return (
    <Sheet title="Paste chat" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Chat text" hint="In WhatsApp, select the messages, copy, and paste here. Text from Export chat works too." error={err && !err.ok && err.field === 'text' ? err.message : undefined}><textarea value={text} onChange={(e) => { setText(e.target.value); setCat(''); setCourse(null) }} rows={6} data-focus className={inputClass + ' h-auto py-2 text-sm'} /></Field>
        {people.length > 1 && <Field label="Who is the customer?"><select value={lead} onChange={(e) => setWho(e.target.value)} className={inputClass}>{people.map((p) => <option key={p}>{p}</option>)}</select></Field>}
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Name (if known)"><Input value={nm} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field><Field label="Mobile (if known)" error={err && !err.ok && err.field === 'phone' ? err.message : undefined}><Input value={ph} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></Field></div>
        {rows.some((m) => m.direction === 'in') && (
          <div className="space-y-3 rounded-xl border border-line p-3">
            <div className="flex flex-wrap items-center gap-2"><Pill tone={TONE[r.category]}>{CATEGORY[r.category]}</Pill>{r.needs_review && <Pill tone="amber">Needs review</Pill>}<span className="text-sm text-muted">{rows.length} message{rows.length === 1 ? '' : 's'}</span></div>
            <p className="text-sm">{r.summary}{r.reason && ` ${r.reason}.`}</p><Why list={r.evidence} />
            <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">Category<select value={c} onChange={(e) => setCat(e.target.value as Category)} className={inputClass + ' mt-1'}>{CATS.map((k) => <option key={k} value={k}>{CATEGORY[k]}</option>)}</select></label>
              {c === 'admissions' && <label className="text-sm font-medium">Course<select value={crs} onChange={(e) => setCourse(e.target.value)} className={inputClass + ' mt-1'}><option value="">Not stated</option>{courses.map((x) => <option key={x}>{x}</option>)}</select></label>}</div>
            <p className="text-xs text-muted">{c === 'admissions' && (cat || !r.needs_review) ? ph ? 'Saving finds the lead with this number, or creates it.' : 'Add the mobile number to create a lead. Without it the chat waits in review.' : 'No lead is created from this chat.'}</p>
          </div>
        )}
        {err && !err.ok && !err.field && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
        <button disabled={busy || !rows.some((m) => m.direction === 'in')} className={button() + ' w-full'}>{busy ? 'Saving...' : 'Save chat'}</button>
        <p className="text-xs text-muted">The chat is stored in the CRM and sorted by word rules here. It is not sent to any AI service.</p>
      </form>
    </Sheet>
  )
}

type Tab = 'todo' | 'review' | Category | 'done'
export function WaInbox({ first, start, state, conn, me, courses }: { first: WaRow[]; start: string | null; state: { paste: boolean }; conn: Conn | null; me: Me; courses: string[] }) {
  const router = useRouter(); const [list, setList] = useState(first); const [at, setAt] = useState<string | null>(start); const [tab, setTab] = useState<Tab>(first.some((x) => x.needs_review && !x.done) ? 'review' : 'todo'); const [paste, setPaste] = useState(false); const [n, setN] = useState(0)
  const live = Boolean(conn && !['not_connected', 'in_progress'].includes(conn.state)), admin = me.role === 'admin'
  const load = useCallback(async () => { try { setList(await waList()) } catch {} }, [])
  useEffect(() => { if (!live) return; const t = setInterval(() => { if (!document.hidden) void load() }, 15000); return () => clearInterval(t) }, [live, load])
  useEffect(() => { if (start) setAt(start) }, [start]); useEffect(() => { setList(first) }, [first])
  const open = (id: string | null) => { setAt(id); setN((x) => x + 1); history.replaceState(null, '', id ? '/whatsapp?chat=' + id : '/whatsapp') }
  const inTab = (x: WaRow, t: Tab) => (t === 'done' ? x.done : t === 'review' ? x.needs_review && !x.done : !x.done && (t === 'todo' || (x.category === t && !x.needs_review)))
  const tabs: [Tab, string][] = [['todo', 'All open'], ['review', 'Needs review'], ...CATS.map((c) => [c, SHORT[c]] as [Tab, string]), ['done', 'Done']], shown = list.filter((x) => inTab(x, tab))
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2 text-sm">{conn && <Pill tone={STATE[conn.state].tone}>{STATE[conn.state].label}</Pill>}{conn?.paused && <Pill tone="amber">Paused</Pill>}
          <span className="text-muted">{conn?.state === 'connected' ? `Last message received ${conn.last_event ? ago(conn.last_event) : 'never'}.` : conn?.state === 'awaiting_test' ? 'Waiting for the first real message.' : conn?.state === 'needs_attention' ? (admin ? 'Live chats may be missing.' : 'Live chats may be missing. The Admin was told.') : 'Chats come in through Paste chat.'}</span></div>
        {admin && conn && <Link href="/whatsapp/connect" className={button(live && conn.state !== 'needs_attention' ? 'secondary' : 'primary', 'sm')}><Link2 size={18} /> {conn.state === 'connected' ? 'Connection' : conn.state === 'needs_attention' ? 'Reconnect' : conn.state === 'not_connected' ? 'Connect WhatsApp' : 'Continue setup'}</Link>}
        {state.paste && <button onClick={() => setPaste(true)} className={button(admin ? 'secondary' : 'primary', 'sm')}><ClipboardPaste size={18} /> Paste chat</button>}
      </div>
      {!list.length ? <Empty icon={<MessageCircle size={28} />} title="No chats yet" text={state.paste ? 'Copy a conversation in WhatsApp and paste it here. The CRM shows what the person wants and finds or creates the lead.' : 'Chats sent to your department appear here.'} /> : (
        <div className="card overflow-hidden lg:grid lg:h-[calc(100dvh-14rem)] lg:min-h-[480px] lg:grid-cols-[300px_1fr]">
          <div className={`flex min-h-0 min-w-0 flex-col border-line lg:border-r ${at ? 'max-lg:hidden' : ''}`}>
            <div className="scrollbar-none flex shrink-0 gap-2 overflow-x-auto border-b border-line p-3">{tabs.map(([k, l]) => { const q = list.filter((x) => inTab(x, k)).length; return <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)} className={`h-10 shrink-0 rounded-full px-3 text-sm font-medium ${tab === k ? 'bg-ink text-bg' : k === 'review' && q ? 'bg-warn-bg text-warn' : 'bg-tint text-ink'}`}>{l} {q}</button> })}</div>
            <ul className="min-h-0 flex-1 divide-y divide-line lg:overflow-y-auto">
              {shown.map((x) => <li key={x.id}><button onClick={() => open(x.id)} aria-current={x.id === at || undefined} className={`flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-tint/60 ${x.id === at ? 'bg-tint' : ''}`}><Avatar name={x.name} size={38} />
                <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className="truncate font-semibold">{x.name}</span><span className="ml-auto shrink-0 text-xs text-muted">{x.last_message_at && ago(x.last_message_at)}</span></span>
                  <span className="line-clamp-2 text-sm text-muted">{x.summary}</span><span className="mt-1 flex flex-wrap gap-1.5"><From source={x.source} />{x.pending ? <Pill tone="amber">Classification pending</Pill> : <Pill tone={TONE[x.category]}>{SHORT[x.category]}</Pill>}{x.course && <Pill tone="grey">{x.course}</Pill>}{x.needs_review && <Pill tone="amber">Review</Pill>}{x.is_spam && <Pill tone="red">Spam?</Pill>}</span></span></button></li>)}
              {!shown.length && <li className="p-6 text-center text-sm text-muted">Nothing here.</li>}
            </ul>
          </div>
          {at ? <WaPane key={at + n} id={at} me={me} className="min-h-0" onBack={() => open(null)} onMoved={open} onChange={() => { void load(); router.refresh() }} /> : <p className="hidden items-center justify-center text-muted lg:flex">Choose a chat</p>}
        </div>
      )}
      {paste && <PasteChat courses={courses} onClose={() => setPaste(false)} onSaved={(id) => { setPaste(false); setTab('todo'); void load(); open(id); router.refresh() }} />}
    </>
  )
}
