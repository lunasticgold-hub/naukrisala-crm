'use client'

import { BellRing, CalendarCheck, Check, ChevronDown, CircleAlert, CircleCheck, Clock, FlaskConical, LoaderCircle, MessageCircle, RefreshCw, Search, Undo2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { trackLabel, type HistoryItem, type QueueItem, type Subscriber, type Today } from '@/lib/job-alerts'
import { dateTime, longDate } from '@/lib/format'
import { istDay, istTime } from '@/lib/workspace'
import { Sheet, useToast } from './client'
import { button, Empty, Field, inputClass, PageHead, Pill } from './ui'

type R<T> = { ok: true; data: T } | { ok: false; message: string; hint?: string; status: number }
/** All data comes through the CRM's own routes, which check the permission every time. */
async function api<T = unknown>(path: string, body?: unknown): Promise<R<T>> {
  try {
    const r = await fetch('/api/job-alerts' + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => null); if (r.ok && j) return { ok: true, data: j as T }
    return { ok: false, message: j?.message ?? 'Something went wrong. Reload the page.', hint: j?.hint, status: r.status }
  } catch { return { ok: false, message: 'No internet. Check your connection and try again.', status: 0 } }
}
const first = (s: string | null) => s?.split(' ')[0] ?? 'Someone'
const ago = (iso: string | null) => { const m = iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000)) : 0; return m < 1 ? 'just now' : `${m} min ago` }
const dayName = (d: string) => longDate(new Date(d + 'T12:00:00+05:30'))
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
type Tab = 'today' | 'subscribers' | 'history'

export function JobAlerts({ admin, missing, start }: { admin: boolean; missing: string[]; start: Tab }) {
  const [tab, setTab] = useState<Tab>(start)
  const open = (t: Tab) => { setTab(t); history.replaceState(null, '', t === 'today' ? '/job-alerts' : `/job-alerts?tab=${t}`) }
  if (missing.length) return <><PageHead title="Job Alerts" /><Empty icon={<BellRing size={24} />} title="Not connected yet" text={admin ? `Add these in Vercel, then redeploy: ${missing.join(', ')}.` : 'Abhigyan is still connecting this. Please check later.'} /></>
  return (
    <div data-job-alerts>
      <div role="tablist" className="mb-4 flex rounded-[10px] border border-line bg-surface p-1">{([['today', 'Today'], ['subscribers', 'Subscribers'], ['history', 'History']] as [Tab, string][]).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => open(k)} className={`h-11 flex-1 rounded-lg px-2 text-sm font-semibold ${tab === k ? 'bg-tint text-blue-text' : 'text-muted'}`}>{l}</button>)}</div>
      {tab === 'today' ? <TodayTab admin={admin} onSubscribers={() => open('subscribers')} /> : tab === 'subscribers' ? <Subscribers admin={admin} /> : <History />}
    </div>
  )
}

const Loading = () => <p className="flex items-center justify-center gap-2 py-16 text-muted"><LoaderCircle className="animate-spin" size={20} /> Loading…</p>
const Problem = ({ text, again }: { text: string; again: () => void }) => <div role="alert" className="card flex flex-wrap items-center gap-3 p-4"><CircleAlert size={20} className="text-bad" /><span className="mr-auto">{text}</span><button onClick={again} className={button('secondary', 'sm')}>Try again</button></div>

function TodayTab({ admin, onSubscribers }: { admin: boolean; onSubscribers: () => void }) {
  const toast = useToast(); const router = useRouter(); const [d, setD] = useState<Today | null>(null); const [bad, setBad] = useState(''); const [busy, setBusy] = useState(''); const [skip, setSkip] = useState<QueueItem | null>(null); const [cut, setCut] = useState(false); const last = useRef('')
  const load = useCallback(async () => { const r = await api<Today>('/today'); if (r.ok) { setD(r.data); setBad(''); const k = r.data.items.map((i) => i.status).join(); if (last.current && last.current !== k) router.refresh(); last.current = k } else setBad(r.message) }, [router])
  // Fresh when you come back from WhatsApp, and every 20 seconds while the page is open.
  useEffect(() => { void load(); const on = () => { if (document.visibilityState === 'visible') void load() }; const t = setInterval(on, 20_000); document.addEventListener('visibilitychange', on); window.addEventListener('focus', on); return () => { clearInterval(t); document.removeEventListener('visibilitychange', on); window.removeEventListener('focus', on) } }, [load])
  const act = async (key: string, fn: () => Promise<R<unknown>>, good: string | ((x: unknown) => string)) => { setBusy(key); const r = await fn(); toast(r.ok ? { ok: true, message: typeof good === 'string' ? good : good(r.data) } : { ok: false, message: r.message }); await load(); setBusy(''); return r.ok }
  const generate = () => act('generate', () => api('/generate', {}), (x) => { const m = x as { added: number; no_jobs?: number; over_limit?: number }; return `${m.added ? `${people(m.added)} added.` : 'Nobody new to add.'}${m.no_jobs ? ` ${people(m.no_jobs)} had no new matching jobs.` : ''}${m.over_limit ? ` ${m.over_limit} wait for tomorrow (50 a day).` : ''}` })
  const send = async (i: QueueItem) => {
    const w = window.open('', '_blank') // opened by the tap itself, or phones block it
    setBusy(i.id); const r = await api<{ link: string }>(`/${i.id}/claim`, {})
    if (r.ok) { if (w) { w.opener = null; w.location.href = r.data.link } else window.location.href = r.data.link } else { w?.close(); toast({ ok: false, message: r.message }) }
    await load(); setBusy('')
  }
  if (!d) return bad ? <Problem text={bad} again={() => void load()} /> : <Loading />
  const sent = d.items.filter((i) => i.status === 'sent').length, skipped = d.items.filter((i) => i.status === 'skipped').length, left = d.items.filter((i) => i.status === 'pending' || i.status === 'claimed').length, total = d.items.length
  const order = (i: QueueItem) => (i.status === 'claimed' && i.mine ? 0 : i.status === 'pending' ? 1 : i.status === 'claimed' ? 2 : i.status === 'sent' ? 3 : 4)
  const canMake = d.settings.live || d.settings.test_alert_id != null
  return (
    <>
      <PageHead title="Job Alerts" sub={dayName(d.day)}>{canMake && <button disabled={busy === 'generate'} onClick={() => void generate()} className={button(total ? 'secondary' : 'primary', 'sm')}><RefreshCw size={18} className={busy === 'generate' ? 'animate-spin' : ''} /> {busy === 'generate' ? 'Getting the jobs…' : total ? 'Refresh queue' : 'Generate today’s queue'}</button>}</PageHead>
      {bad && <div className="mb-4"><Problem text={bad} again={() => void load()} /></div>}
      {!d.settings.live && <section className="mb-4 rounded-xl bg-warn-bg p-4 text-sm text-warn"><h2 className="flex items-center gap-2 font-semibold"><FlaskConical size={18} /> Test mode</h2><p className="mt-1">{d.settings.live_from ? `The team queue starts on ${dayName(d.settings.live_from)}.` : 'Only the test signup gets into the queue. The old daily digest keeps running until the start date is set.'}</p>
        {admin && <div className="mt-3 flex flex-wrap gap-2">{d.settings.test_alert_id == null && <button onClick={onSubscribers} className={button('secondary', 'sm')}>Choose your own signup</button>}<button onClick={() => setCut(true)} className={button('secondary', 'sm')}><CalendarCheck size={18} /> {d.settings.live_from ? 'Change the start date' : 'Set the start date'}</button></div>}</section>}
      {total > 0 && <div className="card mb-4 p-4"><div className="flex items-baseline justify-between gap-2"><p className="text-lg font-bold tabular-nums">{sent} of {total} sent</p>{skipped > 0 && <p className="text-sm text-muted">{skipped} skipped</p>}</div>
        <div role="progressbar" aria-label="Sent" aria-valuenow={sent} aria-valuemin={0} aria-valuemax={total} className="mt-2 h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-ok" style={{ width: `${(100 * sent) / total}%` }} /></div>
        {d.run && <p className="mt-2 text-xs text-muted">Last generated {istTime(d.run.at)}, {d.run.by_name === 'Automatic' ? 'automatically' : `by ${first(d.run.by_name)}`}</p>}</div>}
      {!total ? <Empty icon={<BellRing size={24} />} title={d.run ? 'Nobody to message today' : 'Queue not generated yet'} text={d.run ? 'No subscriber has new matching jobs right now. You can refresh later.' : canMake ? 'Tap Generate today’s queue. It also happens by itself every morning.' : 'Abhigyan has to choose the test signup or set the start date first.'} />
        : left === 0 && <p className="card mb-4 flex items-center gap-2 p-4 font-semibold text-ok"><CircleCheck size={20} /> All done for today</p>}
      <ul className="space-y-3">{[...d.items].sort((a, b) => order(a) - order(b)).map((i) => <Card key={i.id} i={i} admin={admin} busy={busy === i.id} onSend={() => void send(i)} onSkip={() => setSkip(i)}
        onSent={() => void act(i.id, () => api(`/${i.id}/sent`, {}), `Marked sent to ${first(i.name)}.`)} onRelease={() => void act(i.id, () => api(`/${i.id}/release`, {}), 'Back in the queue. Nothing was recorded.')} />)}</ul>
      {skip && <Skip i={skip} onClose={() => setSkip(null)} onGo={async (reason) => { if (await act(skip.id, () => api(`/${skip.id}/skip`, { reason }), 'Skipped for today.')) setSkip(null) }} />}
      {cut && <Cutover now={d.settings.live_from} onClose={() => setCut(false)} onGo={async (live_from) => { if (await act('cut', () => api('/settings', { live_from }), 'Start date saved.')) setCut(false) }} />}
    </>
  )
}

function Card({ i, admin, busy, onSend, onSkip, onSent, onRelease }: { i: QueueItem; admin: boolean; busy: boolean; onSend: () => void; onSkip: () => void; onSent: () => void; onRelease: () => void }) {
  const [show, setShow] = useState<'' | 'jobs' | 'message'>(''); const other = i.status === 'claimed' && !i.mine, late = i.status === 'pending' && i.opened_mine
  const tab = (k: 'jobs' | 'message', l: string) => <button onClick={() => setShow(show === k ? '' : k)} aria-expanded={show === k} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-text">{l} <ChevronDown size={16} className={show === k ? 'rotate-180' : ''} /></button>
  return (
    <li className={`card p-4 ${i.mine || late ? '!border-blue' : ''} ${other ? 'opacity-70' : ''}`}>
      <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-semibold">{i.name}</h3><p className="text-sm text-muted">{trackLabel(i.track)} · {i.jobs.length} job{i.jobs.length > 1 ? 's' : ''}</p></div>
        {i.status === 'sent' ? <Pill tone="green"><Check size={12} /> Sent</Pill> : i.status === 'skipped' ? <Pill>Skipped</Pill> : i.status === 'claimed' ? <Pill tone="amber">Claimed</Pill> : <Pill tone="blue">Pending</Pill>}</div>
      <div className="mt-1 flex flex-wrap gap-x-5">{tab('jobs', 'Jobs')}{tab('message', 'Message')}</div>
      {show === 'jobs' && <ul className="mb-2 divide-y divide-line rounded-xl border border-line">{i.jobs.map((j) => <li key={j.id} className="px-3 py-2.5 text-sm"><a href={j.url} target="_blank" rel="noreferrer" className="break-words font-medium hover:underline">{j.title}</a><p className="break-words text-muted">{j.company} · {j.location}</p></li>)}</ul>}
      {show === 'message' && <p className="mb-2 whitespace-pre-line rounded-xl bg-line/40 p-3 text-sm [overflow-wrap:anywhere]">{i.message}</p>}
      {i.status === 'sent' && <p className="flex items-center gap-1.5 text-sm text-ok"><CircleCheck size={16} /> Sent by {first(i.sent_by)} · {i.sent_at && istTime(i.sent_at)}</p>}
      {i.status === 'skipped' && <p className="text-sm text-muted">Skipped by {first(i.skipped_by)}: {i.skip_reason}</p>}
      {other && <div className="flex flex-wrap items-center justify-between gap-2"><p className="flex items-center gap-1.5 text-sm font-medium"><Clock size={16} /> Claimed by {first(i.claimed_by)} · {ago(i.claimed_at)}</p>{admin && <button disabled={busy} onClick={onRelease} className={button('ghost', 'sm')}>Release</button>}</div>}
      {i.mine && <><p className="mb-2 text-sm font-medium">Did you send it in WhatsApp?</p><div className="grid grid-cols-2 gap-2"><button disabled={busy} onClick={onSent} className={button() + ' !bg-[#1F9D55] !text-white'}><Check size={20} /> Mark sent</button><button disabled={busy} onClick={onRelease} className={button('secondary')}><Undo2 size={18} /> Not sent</button></div>
        {i.link && <a href={i.link} target="_blank" rel="noreferrer" className={button('ghost', 'sm') + ' mt-1 w-full'}><MessageCircle size={18} /> Open WhatsApp again</a>}</>}
      {late && <div className="mb-3 rounded-xl bg-warn-bg p-3"><p className="mb-2 text-sm text-warn">You opened WhatsApp for this at {i.opened_at && istTime(i.opened_at)} and did not confirm. Did you send it?</p><div className="grid grid-cols-2 gap-2"><button disabled={busy} onClick={onSent} className={button('primary', 'sm') + ' !bg-[#1F9D55] !text-white'}>Mark sent</button><button disabled={busy} onClick={onRelease} className={button('secondary', 'sm')}>Not sent</button></div></div>}
      {i.status === 'pending' && !late && <>{i.opened_by && <p className="mb-2 rounded-lg bg-warn-bg p-2.5 text-sm text-warn">{first(i.opened_by)} opened WhatsApp for this at {i.opened_at && istTime(i.opened_at)} but did not confirm. Ask before you send.</p>}
        <div className="flex gap-2"><button disabled={busy} onClick={onSend} className={button() + ' h-13 min-w-0 flex-1 !bg-[#1F9D55] !text-white'}><MessageCircle size={20} /> {busy ? 'Opening…' : 'Send on WhatsApp'}</button><button disabled={busy} onClick={onSkip} className={button('secondary') + ' h-13'}>Skip</button></div></>}
    </li>
  )
}

function Skip({ i, onClose, onGo }: { i: QueueItem; onClose: () => void; onGo: (reason: string) => Promise<void> }) {
  const [t, setT] = useState(''); const [busy, setBusy] = useState(false)
  return <Sheet title={`Skip ${first(i.name)} today?`} onClose={onClose}><p className="mb-4 text-sm">Nothing is recorded as sent. The same jobs can come again tomorrow while they are new.</p>
    <Field label="Reason"><input data-focus value={t} onChange={(e) => setT(e.target.value)} maxLength={200} placeholder="Already spoken today" className={inputClass} /></Field><div className="mt-2 flex flex-wrap gap-2">{['Already spoken today', 'Wrong number', 'Asked to wait'].map((x) => <button key={x} type="button" onClick={() => setT(x)} className="min-h-11 rounded-full border border-line px-4 text-sm font-medium">{x}</button>)}</div>
    <button disabled={busy || t.trim().length < 3} onClick={async () => { setBusy(true); await onGo(t); setBusy(false) }} className={button() + ' mt-5 w-full'}>Skip for today</button></Sheet>
}
function Cutover({ now, onClose, onGo }: { now: string | null; onClose: () => void; onGo: (d: string) => Promise<void> }) {
  const [v, setV] = useState(now ?? ''); const [ok, setOk] = useState(false); const [busy, setBusy] = useState(false)
  return <Sheet title="Start the team queue" onClose={onClose}><p className="mb-4 text-sm">From this day, all subscribers get into the CRM queue. The old daily digest must be switched off on the same day. If both run, people miss jobs or get them twice.</p>
    <Field label="Start date"><input data-focus type="date" min={istDay()} value={v} onChange={(e) => setV(e.target.value)} className={inputClass} /></Field>
    <label className="mt-3 flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="size-5 shrink-0" /> The old digest will not run on or after this day</label>
    <button disabled={busy || !v || !ok} onClick={async () => { setBusy(true); await onGo(v); setBusy(false) }} className={button() + ' mt-4 w-full'}>Save start date</button>{now && <button disabled={busy} onClick={async () => { setBusy(true); await onGo(''); setBusy(false) }} className={button('ghost', 'sm') + ' mt-2 w-full'}>Go back to test mode</button>}</Sheet>
}

function Subscribers({ admin }: { admin: boolean }) {
  const toast = useToast(); const [l, setL] = useState<Subscriber[] | null>(null); const [test, setTest] = useState<{ id: number | null; live: boolean } | null>(null); const [bad, setBad] = useState(''); const [q, setQ] = useState(''); const [ask, setAsk] = useState<Subscriber | null>(null); const [busy, setBusy] = useState(false)
  const load = useCallback(async () => { const [r, t] = await Promise.all([api<{ list: Subscriber[] }>('/subscribers'), admin ? api<Today>('/today') : null]); if (r.ok) { setL(r.data.list); setBad('') } else setBad(r.message); if (t?.ok) setTest({ id: t.data.settings.test_alert_id, live: t.data.settings.live }) }, [admin])
  useEffect(() => { void load() }, [load])
  const go = async (path: string, body: unknown, good: string) => { setBusy(true); const r = await api(path, body); toast({ ok: r.ok, message: r.ok ? good : r.message }); await load(); setBusy(false); setAsk(null) }
  if (!l) return bad ? <Problem text={bad} again={() => void load()} /> : <Loading />
  const digits = q.replace(/\D/g, ''), list = l.filter((s) => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase()) || (digits.length > 2 && s.whatsapp.includes(digits)))
  return (
    <>
      <PageHead title="Subscribers" sub={`${l.filter((s) => s.active).length} active${l.some((s) => !s.active) ? `, ${l.filter((s) => !s.active).length} opted out` : ''}`} />
      {bad && <div className="mb-4"><Problem text={bad} again={() => void load()} /></div>}
      <label className="relative mb-4 block"><span className="sr-only">Search name or number</span><Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} type="search" autoComplete="off" placeholder="Search name or number" className={inputClass + ' pl-10'} /></label>
      {!list.length ? <p className="card p-5 text-center text-sm text-muted">{l.length ? 'Nobody matches.' : 'No signups yet.'}</p> : <ul className="grid gap-3 lg:grid-cols-2">{list.map((s) => (
        <li key={s.alert_id} className="card p-4"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-semibold">{s.name}{s.signups > 1 && <span className="ml-1.5 text-sm font-medium text-muted" title={`${s.signups} signups`}>×{s.signups}</span>}</h3><p className="tabular-nums">{s.whatsapp.slice(0, 5)} {s.whatsapp.slice(5)}</p></div>{s.active ? <Pill tone="green">Active</Pill> : <Pill tone="red">Opted out</Pill>}</div>
          <p className="mt-1 text-sm text-muted">{trackLabel(s.track)} · joined {dateTime(s.joined).split(',')[0]}</p><p className="text-sm text-muted">{s.last_sent ? `Last sent ${dateTime(s.last_sent).split(',')[0]} · ${s.digests} time${s.digests > 1 ? 's' : ''}` : 'Never sent'}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">{s.active ? <button disabled={busy} onClick={() => setAsk(s)} className={button('secondary', 'sm')}>Opt out</button> : <button disabled={busy} onClick={() => void go('/subscribers/reactivate', { alert_id: s.alert_id }, `${first(s.name)} gets alerts again.`)} className={button('secondary', 'sm')}>Reactivate</button>}
            {admin && test && !test.live && s.active && (test.id === s.alert_id ? <Pill tone="amber"><FlaskConical size={12} /> Test signup</Pill> : <button disabled={busy} onClick={() => void go('/settings', { test_alert_id: s.alert_id }, 'This signup is used for the test.')} className={button('ghost', 'sm')}>Use for my test</button>)}</div></li>))}</ul>}
      {ask && <Sheet title={`Stop alerts for ${first(ask.name)}?`} onClose={() => setAsk(null)}><p>They get no more {trackLabel(ask.track)} alerts, and today’s message is taken out of the queue. You can reactivate them later.</p><div className="mt-5 grid grid-cols-2 gap-3"><button onClick={() => setAsk(null)} className={button('secondary')}>Cancel</button><button disabled={busy} onClick={() => void go('/subscribers/opt-out', { alert_id: ask.alert_id }, `${first(ask.name)} is opted out.`)} className={button('danger')}>Opt out</button></div></Sheet>}
    </>
  )
}

const STATUS: Record<HistoryItem['status'], [string, 'green' | 'grey' | 'amber' | 'red']> = { sent: ['Sent', 'green'], skipped: ['Skipped', 'grey'], pending: ['Not sent', 'amber'], claimed: ['Not confirmed', 'amber'], failed: ['Failed', 'red'] }
function History() {
  const [day, setDay] = useState(() => istDay(new Date(Date.now() - 864e5))); const [l, setL] = useState<HistoryItem[] | null>(null); const [bad, setBad] = useState(''); const [open, setOpen] = useState<HistoryItem | null>(null)
  const load = useCallback(async () => { if (!day) return; setL(null); const r = await api<{ list: HistoryItem[] }>(`/history?date=${day}`); if (r.ok) { setL(r.data.list); setBad('') } else setBad(r.message) }, [day])
  useEffect(() => { void load() }, [load])
  return (
    <>
      <PageHead title="History" sub={day && dayName(day)} />
      <div className="mb-4 max-w-xs"><Field label="Date"><input type="date" max={istDay()} value={day} onChange={(e) => setDay(e.target.value)} className={inputClass} /></Field></div>
      {bad ? <Problem text={bad} again={() => void load()} /> : !l ? <Loading /> : !l.length ? <p className="card p-5 text-center text-sm text-muted">No queue on this day.</p> : <><p className="mb-2 text-sm text-muted">{l.filter((i) => i.status === 'sent').length} of {l.length} sent</p><ul className="card divide-y divide-line">{l.map((i) => (
        <li key={i.id}><button onClick={() => setOpen(i)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-tint/60"><span className="min-w-0 flex-1"><span className="block break-words font-medium">{i.name}</span><span className="block text-sm text-muted">{trackLabel(i.track)} · {i.count} job{i.count > 1 ? 's' : ''}{i.by && i.at && ` · ${first(i.by)}, ${istTime(i.at)}`}</span></span><Pill tone={STATUS[i.status][1]}>{STATUS[i.status][0]}</Pill></button></li>))}</ul></>}
      {open && <Sheet title={open.name} onClose={() => setOpen(null)}><p className="mb-3 text-sm text-muted">{STATUS[open.status][0]}{open.by && open.at && ` by ${first(open.by)}, ${dateTime(open.at)}`}{open.reason && `: ${open.reason}`}</p><p className="whitespace-pre-line rounded-xl bg-line/40 p-3 text-sm [overflow-wrap:anywhere]">{open.message}</p></Sheet>}
    </>
  )
}
