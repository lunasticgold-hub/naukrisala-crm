'use client'

import { CheckCircle2, MessageCircle, ScrollText } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { addNote, createTask, findMobile, logCall, logWhatsapp, setStage } from '@/lib/lead-actions'
import { chipTime, COMMENT_NEEDED, fillTemplate, istToIso, LOST_REASONS, OUTCOMES, SOURCES, STAGES, TASK_TYPES, waLink, type Lead, type Outcome, type Stage, type Template } from '@/lib/leads'
import type { Result } from '@/lib/types'
import { createLeadOnce } from '@/lib/free-actions'
import { enqueue, offline } from '@/lib/outbox'
import { CommentBox } from './comment-box'
import { Sheet, useToast } from './client'
import { button, Field, Input, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string }
const Err = ({ r, f }: { r: Result; f?: string }) => (r && !r.ok && (f ? r.field === f : !r.field) ? <p role="alert" className="shake mt-1.5 text-sm font-medium text-bad">{r.message}</p> : null)
const Select = (p: React.ComponentProps<'select'>) => <select {...p} className={inputClass} />

/* ---------------- Add lead ---------------- */
export function AddLead({ courses, people, canAssign, onClose }: { courses: string[]; people: Person[]; canAssign: boolean; onClose: () => void }) {
  const router = useRouter(); const toast = useToast()
  const [r, setR] = useState<(Result & { id?: string }) | null>(null)
  const [dup, setDup] = useState<{ id?: string; name?: string; owner?: string } | null>(null)
  const [busy, start] = useTransition()
  const [more, setMore] = useState(false)
  const check = async (v: string) => {
    if (v.replace(/\D/g, '').length < 10 || offline()) return setDup(null)
    try { const d = await findMobile(v); setDup(d?.exists ? d : null) } catch { setDup(null) } // offline: checked again when it syncs
  }
  return (
    <Sheet title="Add lead" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault()
        const p = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        const ref = crypto.randomUUID()
        const later = () => { enqueue('lead', p, `Lead: ${p.full_name || p.mobile}`); toast({ ok: true, message: 'No internet. Lead saved on this phone and will be sent automatically.' }); onClose() }
        if (offline()) return later()
        start(async () => {
          let res
          try { res = await createLeadOnce(p, ref) } catch { return later() }
          setR(res)
          if (res?.ok) { toast(res); onClose(); router.push(`/leads/${res.id}`) }
        })
      }}>
        <Field label="Mobile number"><Input name="mobile" type="tel" inputMode="tel" autoFocus placeholder="98765 43210" onChange={(e) => check(e.target.value)} error={r?.field === 'mobile' ? r.message : undefined} /></Field>
        <Err r={r} f="mobile" />
        {dup && (
          <div role="alert" className="rounded-xl border border-warn bg-warn-bg p-3 text-sm">
            <p className="font-semibold text-warn">This number is already a lead{dup.name ? `: ${dup.name.replace('[Sample] ', '')}` : dup.owner ? ` (with ${dup.owner})` : ''}.</p>
            {dup.id && <Link href={`/leads/${dup.id}`} onClick={onClose} className={button('secondary', 'sm') + ' mt-2'}>Open existing lead</Link>}
          </div>
        )}
        <Field label="Full name"><Input name="full_name" autoComplete="off" error={r?.field === 'full_name' ? r.message : undefined} /></Field>
        <Err r={r} f="full_name" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Course"><Select name="course" defaultValue="AML & KYC">{courses.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Source"><Select name="source" defaultValue="Manual">{SOURCES.filter((s) => s !== 'CSV Import').map((s) => <option key={s}>{s}</option>)}</Select></Field>
        </div>
        {canAssign && (
          <Field label="Assign to" hint="Leave on Auto and the next caller gets it.">
            <Select name="owner_id" defaultValue=""><option value="">Auto (round-robin)</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</Select>
          </Field>
        )}
        <button type="button" onClick={() => setMore(!more)} className={button('ghost', 'sm')}>{more ? 'Fewer details' : 'More details'}</button>
        <div className={more ? 'space-y-4' : 'hidden'}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priority"><Select name="priority" defaultValue="warm"><option value="hot">Hot</option><option value="warm">Warm</option><option value="cold">Cold</option></Select></Field>
            <Field label="City"><Input name="city" /></Field>
          </div>
          <Field label="Email"><Input name="email" type="email" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Graduation year"><Input name="graduation_year" inputMode="numeric" /></Field>
            <Field label="Experience (years)"><Input name="experience_years" inputMode="decimal" /></Field>
          </div>
          <Field label="Current role"><Input name="current_profile" /></Field>
          <Field label="Note"><textarea name="notes" rows={2} className={inputClass + ' h-auto py-2'} /></Field>
        </div>
        <Err r={r} />
        <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Saving...' : 'Save lead'}</button>
      </form>
    </Sheet>
  )
}

/* ---------------- WhatsApp ---------------- */
export function WhatsAppSheet({ lead, templates, me, onClose }: { lead: Lead; templates: Template[]; me: string; onClose: () => void }) {
  const [key, setKey] = useState(templates[0]?.key ?? '')
  const t = templates.find((x) => x.key === key)
  const [text, setText] = useState(t ? fillTemplate(t.body, lead, me) : '')
  const toast = useToast()
  return (
    <Sheet title={`WhatsApp ${lead.full_name.replace('[Sample] ', '').split(' ')[0]}`} onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-2">
        {templates.map((x) => <button key={x.key} type="button" onClick={() => { setKey(x.key); setText(fillTemplate(x.body, lead, me)) }} className={`min-h-11 rounded-full border px-3 text-sm font-medium ${x.key === key ? 'border-blue bg-blue text-on-blue' : 'border-line'}`}>{x.name}</button>)}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} aria-label="Message" className={inputClass + ' h-auto py-2'} />
      <a href={waLink(lead.whatsapp ?? lead.mobile, text)} target="_blank" rel="noreferrer" onClick={() => { void logWhatsapp(lead.id, key).then(toast); onClose() }}
        className={button('primary') + ' mt-4 w-full !bg-[#25D366] !text-[#0b3d1f]'}><MessageCircle size={20} /> Open WhatsApp</a>
    </Sheet>
  )
}

/* ---------------- Caller script ---------------- */
export function Script({ text, lead, me, brain = [] }: { text: string; lead?: Lead; me: string; brain?: { id: string; title: string }[] }) {
  const body = lead ? fillTemplate(text, lead, me) : text
  return (
    <details className="card group">
      <summary className="flex min-h-12 items-center gap-2 px-4 font-semibold"><ScrollText size={18} className="text-blue-text" /> Caller script & objections</summary>
      {brain.length > 0 && <div className="flex flex-wrap gap-2 border-t border-line px-4 py-2.5"><span className="self-center text-xs font-semibold text-muted">From Brain:</span>{brain.map((b) => <a key={b.id} href={`/brain/${b.id}`} target="_blank" rel="noreferrer" className="rounded-full bg-tint px-2.5 py-1 text-xs font-semibold text-blue-text">{b.title}</a>)}</div>}
      <div className="whitespace-pre-wrap border-t border-line px-4 py-3 text-sm leading-relaxed">{body}</div>
    </details>
  )
}

/* ---------------- Disposition: log a call ---------------- */
export function Disposition({ lead, startedAt, onSaved, onCancel, saveLabel = 'Save & Next Lead' }: { lead: Lead; startedAt: number | null; onSaved: (r: Result) => void; onCancel?: () => void; saveLabel?: string }) {
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [secs, setSecs] = useState(0)
  const [note, setNote] = useState('')
  const [next, setNext] = useState('')
  const [demo, setDemo] = useState('')
  const [reason, setReason] = useState('')
  const [r, setR] = useState<Result>(null)
  const [busy, start] = useTransition()
  const draftKey = `crm-draft-${lead.id}`
  useEffect(() => { try { setNote(localStorage.getItem(draftKey) ?? '') } catch {} }, [draftKey])
  useEffect(() => { try { note ? localStorage.setItem(draftKey, note) : localStorage.removeItem(draftKey) } catch {} }, [note, draftKey])
  useEffect(() => {
    if (!startedAt) return
    const t = setInterval(() => setSecs(Math.round((Date.now() - startedAt) / 1000)), 1000)
    return () => clearInterval(t)
  }, [startedAt])
  const o = OUTCOMES.find((x) => x.key === outcome)
  const nextStage: Stage | undefined = o?.stage ?? (outcome === 'connected' && ['new', 'assigned', 'attempting'].includes(lead.stage) ? 'connected' : outcome && ['new', 'assigned'].includes(lead.stage) ? 'attempting' : undefined)
  const save = () => start(async () => {
    if (!outcome) return setR({ ok: false, message: 'Choose what happened.', field: 'outcome' })
    if (COMMENT_NEEDED[outcome] && !note.trim()) return setR({ ok: false, message: `Add a comment for “${o?.label}”: ${COMMENT_NEEDED[outcome]!.replace(/^./, (c) => c.toLowerCase())}`, field: 'note' })
    const res = await logCall({ lead: lead.id, outcome, duration: secs, note, next: istToIso(next), reason, demo: istToIso(demo) })
    setR(res)
    if (res?.ok) { try { localStorage.removeItem(draftKey) } catch {}; onSaved({ ok: true, message: next ? 'Saved. Follow-up task created.' : 'Saved.' }) }
  })
  const chips: [string, Parameters<typeof chipTime>[0]][] = [['+2 hrs', '2h'], ['Tomorrow 11 AM', 'tom11'], ['Tomorrow 4 PM', 'tom4'], ['+3 days', '3d']]
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="font-semibold">What happened?</p>
        <label className="flex items-center gap-2 text-sm text-muted">Talk time
          <input aria-label="Talk time in minutes" inputMode="numeric" value={Math.floor(secs / 60)} onChange={(e) => setSecs((Number(e.target.value) || 0) * 60 + (secs % 60))} className="h-11 w-14 rounded-lg border border-line bg-surface text-center text-base" />
          min{startedAt && <span className="tabular-nums text-ok">{String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}</span>}
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {OUTCOMES.map((x) => (
          <button key={x.key} type="button" aria-pressed={outcome === x.key} onClick={() => { setOutcome(x.key); setR(null) }}
            className={`min-h-12 rounded-[10px] border px-2 text-sm font-semibold ${outcome === x.key ? 'border-blue bg-blue text-on-blue' : 'border-line bg-surface hover:bg-tint'}`}>{x.label}</button>
        ))}
      </div>
      <Err r={r} f="outcome" />
      {outcome && (
        <div className="rise space-y-4">
          {(o?.needs === 'next' || outcome === 'connected' || outcome === 'interested') && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Call back {o?.needs === 'next' ? '' : '(optional)'}</legend>
              <div className="mb-2 flex flex-wrap gap-2">{chips.map(([l, k]) => <button key={k} type="button" onClick={() => setNext(chipTime(k))} className={`min-h-11 rounded-full border px-3 text-sm font-medium ${next === chipTime(k) ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>{l}</button>)}</div>
              <input type="datetime-local" aria-label="Pick date and time" value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
              <Err r={r} f="next" />
            </fieldset>
          )}
          {o?.needs === 'demo' && <Field label="Demo date and time"><input type="datetime-local" value={demo} onChange={(e) => setDemo(e.target.value)} className={inputClass} /></Field>}
          <Err r={r} f="demo" />
          {o?.needs === 'reason' && <Field label="Reason"><select value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}><option value="">Choose a reason</option>{LOST_REASONS.map((x) => <option key={x}>{x}</option>)}</select></Field>}
          <Err r={r} f="reason" />
          {nextStage && nextStage !== lead.stage && <p className="rounded-lg bg-tint px-3 py-2 text-sm">Stage will change: <b>{STAGES.find((s) => s.key === lead.stage)?.label}</b> → <b>{STAGES.find((s) => s.key === nextStage)?.label}</b></p>}
        </div>
      )}
      <CommentBox value={note} onChange={(v) => { setNote(v); if (r?.field === 'note') setR(null) }} required={outcome ? COMMENT_NEEDED[outcome] : undefined} error={r?.field === 'note' ? r.message : undefined} />
      <Err r={r} />
      <div className={`sticky z-10 -mx-1 flex gap-2 bg-surface px-1 pb-1 pt-2 ${saveLabel === 'Save' ? 'bottom-0' : 'bottom-16 sm:bottom-0'}`}>
        {onCancel && <button type="button" onClick={onCancel} className={button('secondary') + ' h-14'}>Cancel</button>}
        <button type="button" disabled={busy} onClick={save} className={button() + ' h-14 flex-1 text-base'}>{busy ? 'Saving...' : <><CheckCircle2 size={20} /> {saveLabel}</>}</button>
      </div>
    </div>
  )
}

/* ---------------- Stage change, note, task ---------------- */
export function StageSheet({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const [stage, setS] = useState<Stage>(lead.stage); const [reason, setReason] = useState(''); const [r, setR] = useState<Result>(null); const [busy, start] = useTransition(); const toast = useToast()
  return (
    <Sheet title="Change stage" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">{STAGES.map((s) => <button key={s.key} type="button" onClick={() => setS(s.key)} aria-pressed={stage === s.key} className={`min-h-12 rounded-[10px] border px-2 text-sm font-semibold ${stage === s.key ? 'border-blue bg-blue text-on-blue' : 'border-line'}`}>{s.label}</button>)}</div>
      {(stage === 'lost' || stage === 'not_interested') && <div className="mt-4"><Field label="Reason"><select value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}><option value="">Choose a reason</option>{LOST_REASONS.map((x) => <option key={x}>{x}</option>)}</select></Field></div>}
      <Err r={r} f="reason" /><Err r={r} />
      <button disabled={busy || stage === lead.stage} onClick={() => start(async () => { const res = await setStage(lead.id, stage, reason); setR(res); if (res?.ok) { toast(res); onClose() } })} className={button() + ' mt-4 w-full'}>{busy ? 'Saving...' : 'Save stage'}</button>
    </Sheet>
  )
}
export function NoteBox({ leadId }: { leadId: string }) {
  const [text, setText] = useState(''); const [busy, start] = useTransition(); const toast = useToast(); const ref = useRef<HTMLTextAreaElement>(null)
  return (
    <form className="card p-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await addNote(leadId, text); toast(r); if (r?.ok) setText('') }) }}>
      <textarea ref={ref} value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="New note" placeholder="Add a note" className={inputClass + ' h-auto py-2'} />
      <button disabled={busy || !text.trim()} className={button('primary', 'sm') + ' mt-2'}>{busy ? 'Saving...' : 'Add note'}</button>
    </form>
  )
}
export function AddTask({ people, leadId, leadName, meetingId, meId, meRole, adminName, onClose }: { people: Person[]; leadId?: string; leadName?: string; meetingId?: string; meId: string; meRole?: string; adminName?: string; onClose: () => void }) {
  const [r, setR] = useState<Result>(null); const [busy, start] = useTransition(); const toast = useToast(); const router = useRouter()
  const KEY = 'crm-task-draft'
  const draft = useRef<Record<string, string>>({})
  useEffect(() => { try { draft.current = JSON.parse(localStorage.getItem(KEY) || '{}') } catch {} }, [])
  const [due, setDue] = useState(() => chipTime('2h').slice(0, 11) + '18:00')
  const [who, setWho] = useState(meId); const [q, setQ] = useState(''); const [picking, setPicking] = useState(false)
  const role = meRole ?? people.find((p) => p.id === meId)?.role
  const review = Boolean(meetingId) || (role !== 'admin' && who !== meId)
  const chosen = people.find((p) => p.id === who)
  const found = people.filter((p) => !q || p.full_name.toLowerCase().includes(q.toLowerCase()))
  const roleName = (x: string) => (x === 'admin' ? 'Admin' : x === 'manager' ? 'Manager' : 'Member')
  const save = (f: FormData) => {
    const p = { title: String(f.get('title')), description: String(f.get('description') ?? ''), type: String(f.get('type')), assignee_id: who, priority: String(f.get('priority')), due_at: istToIso(due), proof_required: f.get('proof') === 'on', lead_id: leadId ?? '', meeting_id: meetingId ?? '', source_quote: String(f.get('quote') ?? ''), source_ts: String(f.get('ts') ?? '') }
    if (!navigator.onLine) { try { localStorage.setItem(KEY, JSON.stringify({ title: p.title, description: p.description })) } catch {}; setR({ ok: false, message: 'You are offline. Your task is saved as a draft on this phone. Send it again when online.' }); return }
    start(async () => { const res = await createTask(p); setR(res); if (res?.ok) { try { localStorage.removeItem(KEY) } catch {}; toast(res); onClose(); router.refresh() } })
  }
  return (
    <Sheet title={meetingId ? 'Add action item' : leadName ? `Task for ${leadName.replace('[Sample] ', '')}` : 'Assign a task'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(new FormData(e.currentTarget)) }} onChange={(e) => { const f = new FormData(e.currentTarget); try { localStorage.setItem(KEY, JSON.stringify({ title: f.get('title'), description: f.get('description') })) } catch {} }}>
        <Field label="What needs to be done?"><Input name="title" data-focus defaultValue={draft.current.title} error={r?.field === 'title' ? r.message : undefined} /></Field><Err r={r} f="title" />
        <div>
          <p className="mb-1.5 text-sm font-medium">Give to</p>
          {!picking ? (
            <button type="button" onClick={() => setPicking(true)} className={inputClass + ' flex items-center justify-between text-left'}>
              <span className="truncate font-medium">{who === meId ? 'Me' : chosen?.full_name}<span className="ml-2 text-sm font-normal text-muted">{chosen && roleName(chosen.role)}</span></span><span className="text-sm text-blue-text">Change</span>
            </button>
          ) : (
            <div className="rounded-xl border border-line p-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus placeholder="Search name" aria-label="Search team member" className={inputClass} />
              <ul className="mt-2 max-h-52 overflow-y-auto">{found.map((p) => (
                <li key={p.id}><button type="button" onClick={() => { setWho(p.id); setPicking(false); setQ('') }} className={`flex min-h-12 w-full items-center justify-between rounded-lg px-3 text-left ${p.id === who ? 'bg-tint' : 'hover:bg-tint/60'}`}>
                  <span className="font-medium">{p.id === meId ? `Me (${p.full_name})` : p.full_name}</span><span className="text-xs text-muted">{roleName(p.role)}</span></button></li>))}</ul>
            </div>
          )}
          <Err r={r} f="assignee_id" />
        </div>
        <fieldset><legend className="mb-1.5 text-sm font-medium">Due</legend>
          <div className="mb-2 flex flex-wrap gap-2">{[['Today 6 PM', chipTime('2h').slice(0, 11) + '18:00'], ['Tomorrow 11 AM', chipTime('tom11')], ['+3 days', chipTime('3d')]].map(([l, v]) => <button key={l} type="button" onClick={() => setDue(v)} className={`min-h-11 rounded-full border px-3 text-sm font-medium ${due === v ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>{l}</button>)}</div>
          <input type="datetime-local" aria-label="Due date and time" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Priority"><Select name="priority" defaultValue="normal"><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></Select></Field>
          <Field label="Type"><Select name="type" defaultValue={leadId ? 'Call Follow-up' : 'Other'}>{TASK_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
        </div>
        {meetingId && <div className="grid grid-cols-[1fr_96px] gap-3"><Field label="Exact quote from the meeting"><Input name="quote" /></Field><Field label="At (seconds)"><Input name="ts" inputMode="numeric" /></Field></div>}
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" name="proof" className="size-5" /> Proof of work needed</label>
        <Field label="Details (optional)"><textarea name="description" rows={2} defaultValue={draft.current.description} className={inputClass + ' h-auto py-2'} /></Field>
        {review && <p className="rounded-lg bg-violet-100 p-3 text-sm font-medium text-violet-900 dark:bg-violet-950 dark:text-violet-100">This task will go to {adminName ?? 'the Admin'} for review. It goes live after approval.</p>}
        <Err r={r} />
        <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Saving...' : review ? 'Send for Review' : 'Assign Task'}</button>
      </form>
    </Sheet>
  )
}
