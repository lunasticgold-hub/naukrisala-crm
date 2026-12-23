'use client'

import { Ban, CalendarClock, CalendarPlus, Check, ChevronLeft, Clock, ExternalLink, LoaderCircle, Plus, Settings2, Video, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { blockTime, bookCall, cancelCall, decideCall, freeSlots, noShowCall, rescheduleCall, saveOutcome, type Slot } from '@/lib/workspace-actions'
import { CALL_STATE, istDate, istTime, istWhen, TOPICS, topicLabel, type FounderCall, type FounderSettings } from '@/lib/workspace'
import { MSG } from '@/lib/google-msg'
import { Sheet, useToast } from './client'
import { AddTask } from './lead-forms'
import { button, Field, inputClass, Pill } from './ui'

type Person = { id: string; full_name: string; role: string }
const dayKey = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 10)
const gcal = (c: FounderCall, title: string) => {
  const f = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${f(c.starts_at)}/${f(c.ends_at)}`, details: `${c.agenda}\n\n${c.meet_link ?? ''}`, location: c.meet_link ?? '' })}`
}

export function ScheduleView({ me, fs, calls, people, tasks, blocks, startBook, startCall, googleOk, googleReady, gmsg }: { me: { id: string; role: string }; fs: FounderSettings; calls: FounderCall[]; people: Person[]; tasks: { id: string; title: string }[]; blocks: { id: number; starts_at: string; ends_at: string; reason: string | null }[]; startBook: boolean; startCall?: string; googleOk: boolean; googleReady: boolean; gmsg: string }) {
  const router = useRouter()
  const [booking, setBooking] = useState(startBook && !fs.is_founder); const [open, setOpen] = useState<string | null>(startCall ?? null); const [blocking, setBlocking] = useState(false)
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const first = fs.founder_name?.split(' ')[0] ?? 'Abhigyan'
  const upcoming = calls.filter((c) => ['pending', 'confirmed'].includes(c.status) && new Date(c.ends_at) > new Date()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const past = calls.filter((c) => !upcoming.includes(c)).sort((a, b) => b.starts_at.localeCompare(a.starts_at))
  const needOutcome = calls.filter((c) => c.status === 'confirmed' && new Date(c.starts_at) < new Date() && !c.outcome_type)
  const today = upcoming.filter((c) => dayKey(c.starts_at) === dayKey(new Date().toISOString()))
  const call = calls.find((c) => c.id === open)
  const windows = (d: string) => (fs.windows[d] ?? []).map(([a, b]) => `${a}–${b}`).join(', ') || 'Off'
  const row = (c: FounderCall) => (
    <li key={c.id}><button onClick={() => setOpen(c.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-tint/60">
      <span className="w-24 shrink-0"><span className="block font-semibold tabular-nums">{istTime(c.starts_at)}</span><span className="text-xs text-muted">{istDate(c.starts_at)}</span></span>
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{fs.is_founder ? name[c.member_id] ?? 'Team member' : `Call with ${first}`}</span><span className="block truncate text-xs text-muted">{topicLabel(c.topic_type)} · {c.agenda}</span></span>
      <Pill tone={CALL_STATE[c.status].tone}>{CALL_STATE[c.status].label}</Pill>
    </button></li>
  )
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">{fs.is_founder ? 'Founder calls' : `Calls with ${first}`}</h1>
        {fs.is_founder ? <><button onClick={() => setBlocking(true)} className={button('secondary', 'sm')}><Ban size={18} /> Block time</button><Link href="/settings/schedule" className={button('secondary', 'sm')}><Settings2 size={18} /> Availability</Link></>
          : <button onClick={() => setBooking(true)} className={button('primary', 'sm')}><CalendarPlus size={18} /> Book a call</button>}
      </div>
      {gmsg && <p role="status" className={`rounded-lg p-3 text-sm font-medium ${gmsg === 'connected' ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{gmsg === 'connected' ? 'Google Calendar connected. Busy times on it can no longer be booked.' : MSG[gmsg] ?? 'Google sign-in failed. Try again.'}</p>}
      {fs.is_founder && !googleOk && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-warn-bg p-3 text-sm"><p className="mr-auto min-w-0 flex-1 basis-72 text-warn"><b>Google Calendar is not connected.</b> People can still book, but your other events do not block the times.{!googleReady && ' It needs a one-time setup first.'}</p>
        {googleReady ? <a href="/api/google/start?for=calendar" className={button('primary', 'sm')}><CalendarPlus size={18} /> Connect Google Calendar</a> : <Link href="/settings/note-taker#google" className={button('secondary', 'sm')}>See the setup steps</Link>}</div>}
      {!fs.is_founder && !upcoming.length && (
        <button onClick={() => setBooking(true)} className="card flex w-full items-center gap-4 p-5 text-left hover:border-blue">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-tint text-blue-text"><CalendarClock size={24} /></span>
          <span className="min-w-0 flex-1"><span className="block text-lg font-semibold">Book a {fs.slot_minutes}-minute call with {first}</span><span className="block text-sm text-muted">Pick a free slot, write the agenda, done. Usual times: Mon–Sat {windows('1')}.</span></span>
        </button>)}
      {needOutcome.length > 0 && <div className="rounded-xl bg-warn-bg p-3 text-sm text-warn"><b>Add the outcome</b> of {needOutcome.length === 1 ? 'your call' : `${needOutcome.length} calls`}: {needOutcome.map((c) => <button key={c.id} onClick={() => setOpen(c.id)} className="ml-1 font-semibold underline">{istWhen(c.starts_at)}</button>)}</div>}
      {fs.is_founder && <section><h2 className="mb-3 text-lg font-semibold">Today</h2>{today.length ? <ul className="card divide-y divide-line">{today.map(row)}</ul> : <p className="card p-4 text-sm text-muted">No calls today.</p>}</section>}
      <section><h2 className="mb-3 text-lg font-semibold">Upcoming</h2>{upcoming.length ? <ul className="card divide-y divide-line">{upcoming.map(row)}</ul> : <p className="card p-4 text-sm text-muted">Nothing booked.</p>}</section>
      {fs.is_founder && <section><h2 className="mb-3 text-lg font-semibold">Availability</h2>
        <div className="card p-4 text-sm"><ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">{['1', '2', '3', '4', '5', '6', '7'].map((d) => <li key={d} className="flex justify-between gap-2"><span className="font-medium">{['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][Number(d)]}</span><span className="text-muted">{windows(d)}</span></li>)}</ul>
          <p className="mt-2 text-xs text-muted">{fs.slot_minutes}-min calls · {fs.buffer_minutes} min buffer · at least {fs.min_notice_hours} h notice · up to {fs.max_advance_days} days ahead · {fs.max_per_day} a day · {fs.max_active_per_member} per person · {fs.approval === 'auto' ? 'confirmed at once' : 'you approve first'}</p></div>
        {blocks.length > 0 && <ul className="card mt-3 divide-y divide-line">{blocks.map((b) => <BlockRow key={b.id} b={b} />)}</ul>}
      </section>}
      {past.length > 0 && <section><h2 className="mb-3 text-lg font-semibold">Past calls</h2><ul className="card divide-y divide-line">{past.slice(0, 20).map(row)}</ul></section>}
      {booking && <Booking fs={fs} tasks={tasks} onClose={() => { setBooking(false); router.replace('/schedule') }} />}
      {call && <CallSheet c={call} fs={fs} me={me} who={name[call.member_id] ?? 'Team member'} people={people} onClose={() => { setOpen(null); router.replace('/schedule') }} onBookAgain={() => { setOpen(null); setBooking(true) }} />}
      {blocking && <BlockSheet onClose={() => setBlocking(false)} />}
    </div>
  )
}

function BlockRow({ b }: { b: { id: number; starts_at: string; ends_at: string; reason: string | null } }) {
  const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  return <li className="flex items-center gap-2 px-4 py-2.5 text-sm"><Ban size={16} className="text-muted" /><span className="min-w-0 flex-1">Blocked {istWhen(b.starts_at)} – {istTime(b.ends_at)}{b.reason ? ` · ${b.reason}` : ''}</span>
    <button disabled={busy} onClick={() => go(async () => { toast(await blockTime('', '', '', b.id)); router.refresh() })} className={button('ghost', 'sm')}>Remove</button></li>
}
function BlockSheet({ onClose }: { onClose: () => void }) {
  const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  const now = new Date(Date.now() + 330 * 60000); const today = now.toISOString().slice(0, 10)
  const [from, setFrom] = useState(now.toISOString().slice(0, 16)); const [to, setTo] = useState(`${today}T23:59`); const [why, setWhy] = useState('')
  const go2 = (s: string, e: string, r: string) => go(async () => { const res = await blockTime(new Date(s + ':00+05:30').toISOString(), new Date(e + ':00+05:30').toISOString(), r); toast(res); if (res?.ok) { onClose(); router.refresh() } })
  return (
    <Sheet title="Block time" onClose={onClose}>
      <button disabled={busy} onClick={() => go2(now.toISOString().slice(0, 16), `${today}T23:59`, 'Blocked for today')} className={button() + ' mb-4 w-full'}>Block the rest of today</button>
      <div className="grid grid-cols-2 gap-3"><Field label="From"><input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} /></Field><Field label="To"><input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} /></Field></div>
      <Field label="Reason (only you see it)"><input value={why} onChange={(e) => setWhy(e.target.value)} className={inputClass} /></Field>
      <button disabled={busy} onClick={() => go2(from, to, why)} className={button('secondary') + ' mt-4 w-full'}>Block this time</button>
    </Sheet>
  )
}

function SlotPicker({ ignore, value, onPick }: { ignore?: string; value: string | null; onPick: (s: Slot) => void }) {
  const [data, setData] = useState<{ slots: Slot[]; calendar: boolean } | null>(null); const [day, setDay] = useState<string | null>(null)
  useEffect(() => { freeSlots(undefined, 14, ignore).then((d) => { setData(d); setDay(d.slots[0] ? dayKey(d.slots[0].starts_at) : null) }) }, [ignore])
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => new Date(Date.now() + 330 * 60000 + i * 864e5).toISOString().slice(0, 10)), [])
  if (!data) return <p className="flex items-center gap-2 py-6 text-muted"><LoaderCircle size={18} className="animate-spin" /> Finding free slots…</p>
  const byDay = data.slots.reduce<Record<string, Slot[]>>((g, s) => ((g[dayKey(s.starts_at)] ??= []).push(s), g), {})
  return (
    <div>
      <div role="listbox" aria-label="Day" className="scrollbar-none -mx-5 mb-3 flex gap-2 overflow-x-auto px-5">
        {days.map((d) => { const n = byDay[d]?.length ?? 0; const sun = new Date(d + 'T12:00:00Z').getUTCDay() === 0; return (
          <button key={d} role="option" aria-selected={day === d} disabled={!n} onClick={() => setDay(d)} className={`flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl border text-sm ${day === d ? 'border-blue bg-blue text-on-blue' : n ? 'border-line bg-surface hover:border-blue' : 'border-line bg-line/40 text-muted'}`}>
            <span className="text-xs">{istDate(d + 'T12:00:00+05:30', { weekday: 'short' })}</span><b className="text-lg leading-tight">{Number(d.slice(8))}</b><span className="text-[10px]">{sun ? 'Off' : n ? `${n} free` : 'Full'}</span>
          </button>) })}
      </div>
      {day && byDay[day] ? <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{byDay[day].map((s) => <button key={s.starts_at} onClick={() => onPick(s)} aria-pressed={value === s.starts_at} className={`h-12 rounded-xl border text-sm font-semibold tabular-nums ${value === s.starts_at ? 'border-blue bg-tint text-blue-text' : 'border-line hover:border-blue'}`}>{istTime(s.starts_at)}</button>)}</div>
        : <p className="card p-4 text-sm text-muted">No free slots in the next 14 days. Ask for an urgent slot below.</p>}
      <p className="mt-2 text-xs text-muted">Times in India time (IST).{data.calendar ? ' Busy times on Abhigyan’s Google Calendar are hidden.' : ''}</p>
    </div>
  )
}

function Booking({ fs, tasks, onClose }: { fs: FounderSettings; tasks: { id: string; title: string }[]; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [slot, setSlot] = useState<Slot | null>(null); const [step, setStep] = useState<'slot' | 'agenda' | 'done'>('slot'); const [urgent, setUrgent] = useState(false)
  const [topic, setTopic] = useState('decision'); const [agenda, setAgenda] = useState(''); const [task, setTask] = useState(''); const [nt, setNt] = useState(true); const [ut, setUt] = useState(''); const [why, setWhy] = useState('')
  const [err, setErr] = useState<{ message: string; field?: string } | null>(null)
  const [done, setDone] = useState<{ id: string; status: string; link: string | null } | null>(null)
  const first = fs.founder_name?.split(' ')[0] ?? 'Abhigyan'
  const confirm = () => go(async () => {
    const starts = urgent ? new Date(ut + ':00+05:30').toISOString() : slot!.starts_at
    const r = await bookCall({ starts_at: starts, topic_type: topic, agenda, linked_task_id: task, note_taker_on: nt, urgent, urgent_reason: why })
    if (!r?.ok) { setErr(r); if (r?.field === 'slot') setStep('slot'); return }
    setDone(r.data as never); setStep('done'); router.refresh()
  })
  const when = urgent ? (ut ? new Date(ut + ':00+05:30').toISOString() : null) : slot?.starts_at ?? null
  return (
    <Sheet title={step === 'done' ? (done?.status === 'confirmed' ? 'Booked ✓' : 'Request sent') : `Book a call with ${first}`} onClose={onClose}>
      {step === 'slot' && (<>
        {err?.field === 'slot' && <p role="alert" className="mb-3 rounded-lg bg-bad-bg p-3 text-sm font-medium text-bad">{err.message}</p>}
        {!urgent ? <SlotPicker value={slot?.starts_at ?? null} onPick={(s) => { setSlot(s); setErr(null); setStep('agenda') }} />
          : <div className="space-y-3"><Field label="Preferred time (IST)"><input type="datetime-local" value={ut} onChange={(e) => setUt(e.target.value)} className={inputClass} /></Field>
              <Field label="Why is it urgent?"><input value={why} onChange={(e) => setWhy(e.target.value)} className={inputClass} /></Field>
              <button disabled={!ut || why.trim().length < 5} onClick={() => setStep('agenda')} className={button() + ' w-full'}>Next: agenda</button></div>}
        <button onClick={() => setUrgent(!urgent)} className={button('ghost', 'sm') + ' mt-3'}>{urgent ? '← Back to free slots' : 'Need a time outside these windows? Ask for an urgent slot'}</button>
      </>)}
      {step === 'agenda' && when && (<div className="space-y-4">
        <button onClick={() => setStep('slot')} className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-tint px-3 text-left text-sm font-semibold text-blue-text"><ChevronLeft size={16} /><Clock size={16} /> {istWhen(when)} · {fs.slot_minutes} min{urgent ? ' · urgent request' : ''} <span className="ml-auto font-normal">Change</span></button>
        <fieldset><legend className="mb-1.5 text-sm font-medium">What is it about?</legend><div className="flex flex-wrap gap-2">{TOPICS.map(([k, l]) => <button key={k} type="button" onClick={() => setTopic(k)} aria-pressed={topic === k} className={`min-h-11 rounded-full border px-3.5 text-sm font-medium ${topic === k ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>{l}</button>)}</div></fieldset>
        <Field label="Agenda" hint={`${agenda.trim().length}/20 characters minimum. What do you need decided or help with?`} error={err?.field === 'agenda' ? err.message : undefined}>
          <textarea data-focus value={agenda} onChange={(e) => setAgenda(e.target.value)} rows={3} className={inputClass + ' h-auto py-2'} placeholder="e.g. Need a decision on the January campaign budget split" /></Field>
        {tasks.length > 0 && <Field label="Linked task (optional)"><select value={task} onChange={(e) => setTask(e.target.value)} className={inputClass}><option value="">None</option>{tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></Field>}
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">Note taker (notes and tasks on the meeting page)<input type="checkbox" checked={nt} onChange={(e) => setNt(e.target.checked)} className="size-5" /></label>
        {err && err.field !== 'agenda' && err.field !== 'slot' && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
        <button disabled={busy || agenda.trim().length < 20} onClick={confirm} className={button() + ' w-full'}>{busy ? 'Booking…' : urgent || fs.approval === 'approve' ? 'Send request' : 'Confirm booking'}</button>
      </div>)}
      {step === 'done' && done && when && (<div className="space-y-4 text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-ok-bg text-ok"><Check size={28} /></span>
        <p className="text-lg font-semibold">{istWhen(when)}</p>
        <p className="text-sm text-muted">{done.status === 'confirmed' ? `You and ${first} are notified in the CRM and on WhatsApp, with reminders 1 hour and 10 minutes before.` : `${first} is notified. You get a message when it is approved (requests expire in 12 hours).`}</p>
        {done.link && <a href={done.link} target="_blank" rel="noreferrer" className={button() + ' w-full'}><Video size={18} /> Meeting link</a>}
        {done.status === 'confirmed' && <a href={gcal({ starts_at: when, ends_at: new Date(new Date(when).getTime() + fs.slot_minutes * 60000).toISOString(), agenda, meet_link: done.link } as FounderCall, `Call with ${first}`)} target="_blank" rel="noreferrer" className={button('secondary') + ' w-full'}><CalendarPlus size={18} /> Add to my calendar</a>}
        <button onClick={onClose} className={button('ghost') + ' w-full'}>Done</button>
      </div>)}
    </Sheet>
  )
}

function CallSheet({ c, fs, me, who, people, onClose, onBookAgain }: { c: FounderCall; fs: FounderSettings; me: { id: string; role: string }; who: string; people: Person[]; onClose: () => void; onBookAgain: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [mode, setMode] = useState<'view' | 'move' | 'cancel' | 'decline' | 'task'>('view'); const [reason, setReason] = useState(''); const [slot, setSlot] = useState<Slot | null>(null)
  const [otype, setOtype] = useState(c.outcome_type ?? 'decision'); const [otext, setOtext] = useState(c.outcome ?? '')
  const founder = fs.is_founder; const first = fs.founder_name?.split(' ')[0] ?? 'Abhigyan'
  const upcoming = ['pending', 'confirmed'].includes(c.status) && new Date(c.starts_at) > new Date()
  const started = new Date(c.starts_at).getTime() < Date.now() + 10 * 60000
  const run = (fn: () => Promise<{ ok: boolean; message: string } | null>, close = true) => go(async () => { const r = await fn(); toast(r); if (r?.ok) { router.refresh(); if (close) onClose(); else setMode('view') } })
  if (mode === 'task') return <AddTask people={people.map((p) => ({ ...p, is_active: true }))} meId={me.id} meRole={me.role} adminName={first} onClose={() => setMode('view')} />
  return (
    <Sheet title={founder ? `Call with ${who}` : `Call with ${first}`} onClose={onClose}>
      <div className="mb-4 flex flex-wrap items-center gap-2"><Pill tone={CALL_STATE[c.status].tone}>{CALL_STATE[c.status].label}</Pill>{c.is_urgent && <Pill tone="red">Urgent</Pill>}<span className="text-sm font-semibold">{istWhen(c.starts_at)} – {istTime(c.ends_at)}</span></div>
      <p className="text-sm text-muted">{topicLabel(c.topic_type)}</p>
      <p className="mb-4 whitespace-pre-line break-words">{c.agenda}</p>
      {c.decline_reason && <p className="mb-3 rounded-lg bg-bad-bg p-3 text-sm text-bad">Declined: {c.decline_reason}</p>}
      {c.cancel_reason && <p className="mb-3 rounded-lg bg-line/60 p-3 text-sm">Cancelled: {c.cancel_reason}</p>}
      {mode === 'view' && (<div className="space-y-3">
        {c.meet_link && ['confirmed', 'completed'].includes(c.status) && <a href={c.meet_link} target="_blank" rel="noreferrer" className={button() + ' w-full'}><Video size={18} /> Join ({c.link_kind === 'google_meet' ? 'Google Meet' : 'Jitsi'})</a>}
        {c.status === 'confirmed' && upcoming && <a href={gcal(c, founder ? `Call with ${who}` : `Call with ${first}`)} target="_blank" rel="noreferrer" className={button('secondary') + ' w-full'}><CalendarPlus size={18} /> Add to calendar</a>}
        {c.meeting_id && <Link href={`/meetings/${c.meeting_id}`} className={button('secondary') + ' w-full'}><ExternalLink size={18} /> Meeting page (notes{c.note_taker_on ? ', note taker' : ''})</Link>}
        {founder && c.status === 'pending' && <div className="grid grid-cols-2 gap-2"><button disabled={busy} onClick={() => setMode('decline')} className={button('secondary')}>Decline</button><button disabled={busy} onClick={() => run(() => decideCall(c.id, true, ''))} className={button()}>Approve</button></div>}
        {upcoming && <div className="grid grid-cols-2 gap-2"><button onClick={() => setMode('move')} className={button('secondary')}>Reschedule</button><button onClick={() => setMode('cancel')} className={button('secondary')}>Cancel</button></div>}
        {(c.status === 'confirmed' || c.status === 'completed') && started && (
          <div className="rounded-xl border border-line p-3">
            <p className="mb-2 font-semibold">Outcome {c.status === 'completed' && <Check size={16} className="inline text-ok" />}</p>
            <div className="mb-2 flex flex-wrap gap-2">{[['decision', 'Decision'], ['next_steps', 'Next steps'], ['no_decision', 'No decision']].map(([k, l]) => <button key={k} onClick={() => setOtype(k)} aria-pressed={otype === k} className={`min-h-11 rounded-full border px-3.5 text-sm font-medium ${otype === k ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>{l}</button>)}</div>
            <textarea value={otext} onChange={(e) => setOtext(e.target.value)} rows={3} placeholder={otype === 'no_decision' ? 'Optional note' : 'What was decided / the next steps'} aria-label="Outcome" className={inputClass + ' h-auto py-2'} />
            <div className="mt-2 flex flex-wrap gap-2"><button disabled={busy} onClick={() => run(() => saveOutcome(c.id, otype, otext), false)} className={button('primary', 'sm')}>Save outcome</button>
              <button onClick={() => setMode('task')} className={button('secondary', 'sm')}><Plus size={16} /> Follow-up task</button>
              {!founder && <button onClick={onBookAgain} className={button('ghost', 'sm')}><CalendarPlus size={16} /> Book follow-up</button>}</div>
            <p className="mt-2 text-xs text-muted">{founder ? 'Your tasks go live at once.' : `Tasks you give others go to ${first} for review.`}</p>
          </div>)}
        {founder && c.status === 'confirmed' && new Date(c.starts_at) < new Date() && !c.outcome_type && <button disabled={busy} onClick={() => { if (confirm(`Mark ${who} as a no-show?`)) run(() => noShowCall(c.id)) }} className={button('ghost', 'sm') + ' w-full'}><X size={16} /> Mark no-show</button>}
        {c.history.length > 1 && <details className="text-sm"><summary className="min-h-11 py-2 font-medium text-muted">History</summary><ul className="space-y-1 text-xs text-muted">{c.history.map((h, i) => <li key={i}>{istWhen(h.at)} · {h.by} {h.what}{h.to ? ` → ${istWhen(h.to)}` : ''}{h.reason ? ` (${h.reason})` : ''}</li>)}</ul></details>}
      </div>)}
      {mode === 'move' && <div><SlotPicker ignore={c.id} value={slot?.starts_at ?? null} onPick={setSlot} />
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" aria-label="Reason" className={inputClass + ' mt-3'} />
        <div className="mt-3 grid grid-cols-2 gap-2"><button onClick={() => setMode('view')} className={button('secondary')}>Back</button><button disabled={!slot || busy} onClick={() => run(() => rescheduleCall(c.id, slot!.starts_at, reason))} className={button()}>Move to {slot ? istTime(slot.starts_at) : '…'}</button></div></div>}
      {(mode === 'cancel' || mode === 'decline') && <div><Field label={mode === 'decline' ? 'Why? (they see it, with your next free slots)' : founder ? 'Reason (they see it)' : 'Reason (optional)'}><textarea data-focus value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className={inputClass + ' h-auto py-2'} /></Field>
        <div className="mt-3 grid grid-cols-2 gap-2"><button onClick={() => setMode('view')} className={button('secondary')}>Back</button>
          <button disabled={busy || (founder && !reason.trim())} onClick={() => run(() => (mode === 'decline' ? decideCall(c.id, false, reason) : cancelCall(c.id, reason)))} className={button('danger')}>{mode === 'decline' ? 'Decline' : 'Cancel call'}</button></div></div>}
    </Sheet>
  )
}
