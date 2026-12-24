'use client'

import { ArrowRightLeft, ArrowUpRight, CalendarPlus, Check, ChevronLeft, ClipboardList, Copy, ListPlus, MessageCircle, MoreHorizontal, Pencil, Phone, PhoneCall, Sparkles, StickyNote, Trash2, UserRound, Undo2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { assignLeads, setTaskStatus, undoTask, updateLead } from '@/lib/lead-actions'
import { ago, dueState, outcomeLabel, shortWhen, SOURCES, taskHome, type Activity, type Call, type Lead, type Task, type Template } from '@/lib/leads'
import { dateTime, showPhone } from '@/lib/format'
import { Sheet, useToast } from './client'
import { DueText, PriorityTag, StagePill } from './lead-bits'
import { CallComment } from './comment-box'
import { AddTask, Disposition, NoteBox, Script, StageSheet } from './lead-forms'
import { WaReply } from './wa-reply'
import { useBrain } from './brain-chat'
import { WaPane } from './wa-inbox'
import { DeleteSheet } from './trash-ui'
import { Avatar, button, Field, Input, inputClass, Pill } from './ui'

type Person = { id: string; full_name: string; role: string; is_active: boolean }
type Me = { id: string; role: string; name: string }
const TABS = ['Timeline', 'Calls', 'WhatsApp', 'Tasks', 'Notes'] as const
const ICON: Record<string, typeof Phone> = { call: PhoneCall, note: StickyNote, task: ClipboardList, whatsapp: MessageCircle, assigned: UserRound, stage: ArrowRightLeft, demo: CalendarPlus, created: ListPlus, import: ListPlus, edit: Pencil, payment: Check }

export function LeadPage({ lead, calls, tasks, acts, people, directory, templates, script, courses, me, chat }: { chat: string | null; lead: Lead; calls: Call[]; tasks: Task[]; acts: Activity[]; people: Person[]; directory: { id: string; full_name: string; role: string }[]; templates: Template[]; script: string; courses: string[]; me: Me }) {
  const router = useRouter(); const toast = useToast(); const [busy, start] = useTransition()
  const [del, setDel] = useState(false)
  const [open, setOpen] = useState<'log' | 'wa' | 'stage' | 'task' | 'more' | 'edit' | 'assign' | null>(null)
  const [callStart, setCallStart] = useState<number | null>(null)
  const [tab, setTab] = useState<(typeof TABS)[number]>('Timeline')
  const [kind, setKind] = useState('all')
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const boss = me.role !== 'caller'; const brain = useBrain()
  const canDelete = me.role === 'admin' || (me.role === 'manager' && Boolean(lead.owner_id) && people.some((p) => p.id === lead.owner_id))
  const team = people.filter((p) => p.is_active && (p.id === me.id || me.role === 'admin' || p.role === 'caller'))
  const n = lead.full_name.replace('[Sample] ', '')
  const call = () => { setCallStart(Date.now()); setOpen('log'); location.href = `tel:${lead.mobile}` }
  const facts: [string, React.ReactNode][] = [
    ['Mobile', <span key="m" className="flex items-center gap-1"><a href={`tel:${lead.mobile}`} className="text-blue-text hover:underline">{showPhone(lead.mobile)}</a><button aria-label="Copy number" onClick={() => { navigator.clipboard.writeText(lead.mobile); toast({ ok: true, message: 'Number copied.' }) }} className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-tint"><Copy size={15} /></button></span>],
    ['WhatsApp', lead.whatsapp ? showPhone(lead.whatsapp) : '—'], ['Email', lead.email ?? '—'], ['City', [lead.city, lead.state].filter(Boolean).join(', ') || '—'],
    ['Graduation year', lead.graduation_year ?? '—'], ['Current role', lead.current_profile ?? '—'], ['Experience', lead.experience_years != null ? `${lead.experience_years} yrs` : '—'],
    ['Company', lead.current_company ?? '—'], ['Prefers', lead.preferred_channel], ['Next follow-up', lead.next_follow_up_at ? <DueText key="d" iso={lead.next_follow_up_at} prefix="Due" /> : '—'],
    ['Calls made', lead.attempts], ['Last contacted', lead.last_contacted_at ? ago(lead.last_contacted_at) : 'Never'], ['Demo', lead.demo_at ? shortWhen(lead.demo_at) : '—'],
  ]
  const shown = acts.filter((a) => kind === 'all' || (kind === 'calls' ? a.kind === 'call' : kind === 'tasks' ? a.kind === 'task' : kind === 'stage' ? a.kind === 'stage' || a.kind === 'assigned' : a.kind === 'note'))

  return (
    <div className="pb-24 lg:pb-0">
      <Link href="/leads" className="-ml-2 mb-1 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text"><ChevronLeft size={18} /> Leads</Link>
      <section className="card p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Avatar name={n} size={52} />
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-xl font-bold tracking-tight sm:text-2xl">{n} {lead.is_sample && <Pill tone="amber">Sample</Pill>}</h1>
            <p className="text-sm text-muted">{lead.course ?? 'No course'} · {lead.source} · added {dateTime(lead.created_at)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button onClick={() => setOpen('stage')} aria-label="Change stage"><StagePill stage={lead.stage} /></button>
              <PriorityTag p={lead.priority} />
              {lead.owner_id ? <PersonLink id={lead.owner_id} on={boss || lead.owner_id === me.id} className="flex items-center gap-1 text-sm font-medium text-blue-text"><Avatar name={name[lead.owner_id] ?? '?'} size={22} />{name[lead.owner_id] ?? 'Someone'}</PersonLink> : <Pill tone="amber">Unassigned</Pill>}
              {boss && <button onClick={() => setOpen('assign')} className="text-sm font-semibold text-blue-text underline-offset-2 hover:underline">{lead.owner_id ? 'Change' : 'Assign'}</button>}
              {lead.lost_reason && <span className="text-sm text-muted">Reason: {lead.lost_reason}</span>}
            </div>
          </div>
        </div>
        <div className="fixed inset-x-0 bottom-16 z-20 grid grid-cols-4 max-sm:[&>button]:!gap-1.5 max-sm:[&>button]:!px-1 [&_svg]:shrink-0 gap-1.5 border-t border-line bg-surface p-2 pb-2 sm:static sm:mt-4 sm:flex sm:flex-wrap sm:border-0 sm:p-0">
          <button onClick={call} className={button('primary') + ' !bg-[#1F9D55] !text-white'}><Phone size={20} /> Call</button>
          <button onClick={() => setOpen('wa')} aria-label="Prepare WhatsApp reply" title="Prepare WhatsApp reply" className={button('secondary')}><MessageCircle size={20} className="text-[#25D366]" /> <span className="max-sm:hidden">Prepare WhatsApp reply</span><span className="sm:hidden">Reply</span></button>
          <button onClick={() => { setCallStart(null); setOpen('log') }} className={button('secondary')}><ClipboardList size={20} /> Log</button>
          <button onClick={() => setOpen('task')} className={button('secondary')}><ListPlus size={20} /> Task</button>
          <button onClick={() => setOpen('more')} className={button('secondary') + ' max-sm:hidden'}><MoreHorizontal size={20} /> More</button>
          <button onClick={() => brain({ lead: lead.id, label: n })} className={button('secondary') + ' max-sm:hidden'}><Sparkles size={20} className="text-blue-text" /> Ask Brain</button>
        </div>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[320px_1fr]">
        <aside className="space-y-4">
          <section className="card p-4">
            <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Details</h2><button onClick={() => setOpen('edit')} className={button('ghost', 'sm')}><Pencil size={16} /> Edit</button></div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm lg:grid-cols-1">
              {facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-muted">{k}</dt><dd className="break-words font-medium">{v}</dd></div>)}
            </dl>
            <button onClick={() => setOpen('more')} className={button('secondary', 'sm') + ' mt-3 w-full sm:hidden'}><MoreHorizontal size={18} /> Change stage, edit and more</button>
          </section>
          <Script text={script} lead={lead} me={me.name} />
        </aside>

        <section className="min-w-0">
          <div role="tablist" className="scrollbar-none mb-3 flex gap-1 overflow-x-auto rounded-xl bg-line/50 p-1">
            {TABS.filter((t) => t !== 'WhatsApp' || chat).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`h-10 flex-1 shrink-0 whitespace-nowrap rounded-lg px-3 text-sm font-semibold ${tab === t ? 'bg-surface shadow-card' : 'text-muted'}`}>{t}{t === 'Calls' ? ` ${calls.length}` : t === 'Tasks' ? ` ${tasks.filter((x) => !['completed', 'cancelled'].includes(x.status)).length}` : ''}</button>)}
          </div>
          {tab === 'Timeline' && (
            <>
              <div className="mb-3 flex flex-wrap gap-1.5">{[['all', 'All'], ['calls', 'Calls'], ['tasks', 'Tasks'], ['stage', 'Stage'], ['notes', 'Notes']].map(([k, l]) => <button key={k} onClick={() => setKind(k)} className={`h-9 rounded-full px-3 text-sm font-medium ${kind === k ? 'bg-ink text-bg' : 'bg-surface text-muted'}`}>{l}</button>)}</div>
              <ol className="card divide-y divide-line">
                {shown.map((a) => {
                  const Icon = ICON[a.kind] ?? ListPlus
                  return (
                    <li key={a.id} className="flex gap-3 px-4 py-3">
                      <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${a.kind === 'payment' ? 'bg-ok-bg text-ok' : a.actor_id ? 'bg-tint text-blue-text' : 'bg-line text-muted'}`}><Icon size={16} /></span>
                      <div className="min-w-0 flex-1">
                        <p className={`break-words text-sm ${a.actor_id ? '' : 'text-muted'}`}>{a.summary}</p>
                        <p className="mt-0.5 text-xs text-muted">{a.actor_id ? <PersonLink id={a.actor_id} on={boss || a.actor_id === me.id} className="font-medium hover:underline">{a.actor_name}</PersonLink> : a.actor_name} · <time title={dateTime(a.created_at)}>{ago(a.created_at)}</time></p>
                      </div>
                    </li>
                  )
                })}
                {!shown.length && <li className="p-5 text-center text-sm text-muted">Nothing here yet.</li>}
              </ol>
            </>
          )}
          {tab === 'Calls' && (
            <ul className="space-y-2">
              {calls.map((c) => (
                <li key={c.id} className="card p-3.5">
                  <div className="flex flex-wrap items-center gap-2"><Pill tone={c.outcome === 'connected' || c.outcome === 'interested' || c.outcome === 'demo_booked' || c.outcome === 'converted' ? 'green' : c.outcome === 'not_interested' || c.outcome === 'wrong_number' ? 'red' : 'amber'}>{outcomeLabel(c.outcome)}</Pill>
                    <span className="text-sm text-muted">{name[c.caller_id] ?? 'Someone'} · {dateTime(c.created_at)}{c.duration_s > 0 && ` · ${Math.floor(c.duration_s / 60)}m ${c.duration_s % 60}s`}</span></div>
                  <CallComment call={c} mine={c.caller_id === me.id} />
                  {c.next_follow_up_at && <p className="mt-1 text-sm text-muted">Follow-up set for {shortWhen(c.next_follow_up_at)}</p>}
                </li>
              ))}
              {!calls.length && <li className="card p-5 text-center text-sm text-muted">No calls yet. Tap Call to start.</li>}
            </ul>
          )}
          {tab === 'WhatsApp' && chat && <WaPane key={chat} id={chat} me={me} className="card overflow-hidden lg:h-[600px]" onChange={() => router.refresh()} onMoved={() => router.refresh()} />}
          {tab === 'Tasks' && (
            <>
              <button onClick={() => setOpen('task')} className={button('secondary', 'sm') + ' mb-3'}><ListPlus size={18} /> Add task</button>
              <ul className="space-y-2">{tasks.map((t) => <TaskRow key={t.id} t={t} who={name[t.assignee_id]} busy={busy} onDone={() => start(async () => { const r = await setTaskStatus(t.id, 'completed', 'Done from lead page'); toast(r); router.refresh() })}
                onUndo={t.assignee_id === me.id || t.assigner_id === me.id || me.role !== 'caller' ? () => start(async () => { toast(await undoTask(t.id)); router.refresh() }) : undefined} />)}
                {!tasks.length && <li className="card p-5 text-center text-sm text-muted">No tasks for this lead.</li>}</ul>
            </>
          )}
          {tab === 'Notes' && (
            <div className="space-y-3">
              <NoteBox leadId={lead.id} />
              <ul className="space-y-2">{acts.filter((a) => a.kind === 'note' || (a.kind === 'call' && a.summary.includes(': '))).map((a) => <li key={a.id} className="card p-3.5 text-sm"><p className="break-words">{a.summary}</p><p className="mt-1 text-xs text-muted">{a.actor_name} · {dateTime(a.created_at)}</p></li>)}</ul>
            </div>
          )}
        </section>
      </div>

      {open === 'log' && <Sheet title={callStart ? `Calling ${n}` : `Log outcome for ${n}`} onClose={() => setOpen(null)}><Disposition lead={lead} startedAt={callStart} saveLabel="Save" onCancel={() => setOpen(null)} onSaved={(r) => { toast(r); setOpen(null); router.refresh() }} /></Sheet>}
      {open === 'wa' && <WaReply lead={lead} templates={templates} me={me} onEdit={() => setOpen('edit')} onClose={() => { setOpen(null); router.refresh() }} />}
      {open === 'stage' && <StageSheet lead={lead} onClose={() => { setOpen(null); router.refresh() }} />}
      {open === 'task' && <AddTask people={directory} leadId={lead.id} leadName={lead.full_name} meId={me.id} meRole={me.role} adminName={directory.find((p) => p.role === 'admin')?.full_name.split(' ')[0]} onClose={() => setOpen(null)} />}
      {open === 'assign' && (
        <Sheet title={lead.owner_id ? 'Change who has this lead' : 'Assign lead'} onClose={() => setOpen(null)}>
          {lead.owner_id && me.role === 'admin' && <button disabled={busy} onClick={() => start(async () => { const r = await assignLeads([lead.id], null); toast(r); setOpen(null); router.refresh() })} className={button('danger', 'sm') + ' mb-3 w-full'}>Unassign from {name[lead.owner_id] ?? 'this person'}</button>}
          <ul className="divide-y divide-line">{team.filter((p) => p.id !== lead.owner_id).map((p) => <li key={p.id}><button disabled={busy} onClick={() => start(async () => { const r = await assignLeads([lead.id], p.id); toast(r); setOpen(null); router.refresh() })} className="flex min-h-14 w-full items-center gap-3 text-left font-medium"><Avatar name={p.full_name} size={34} />{p.full_name}</button></li>)}</ul>
        </Sheet>
      )}
      {open === 'more' && (
        <Sheet title="More" onClose={() => setOpen(null)}>
          <div className="grid gap-2">
            <button onClick={() => setOpen('stage')} className={button('secondary') + ' justify-start'}><ArrowRightLeft size={18} /> Change stage / Mark lost</button>
            <button onClick={() => setOpen('edit')} className={button('secondary') + ' justify-start'}><Pencil size={18} /> Edit details</button>
            {boss && <button onClick={() => setOpen('assign')} className={button('secondary') + ' justify-start'}><UserRound size={18} /> Reassign</button>}
            <button onClick={() => { setTab('Notes'); setOpen(null) }} className={button('secondary') + ' justify-start'}><StickyNote size={18} /> Add note</button>
            <button onClick={() => { setOpen(null); brain({ lead: lead.id, label: n }) }} className={button('secondary') + ' justify-start'}><Sparkles size={18} /> Ask Brain about this lead</button>
            {canDelete && <button onClick={() => { setOpen(null); setDel(true) }} className={button('danger') + ' justify-start'}><Trash2 size={18} /> Delete lead</button>}
          </div>
        </Sheet>
      )}
      {del && <DeleteSheet kind="lead" ids={[lead.id]} what={`${n}, ${lead.course ?? 'no course'}`} onClose={() => setDel(false)} onDone={() => { setDel(false); router.push('/leads'); router.refresh() }} />}
      {open === 'edit' && <EditLead lead={lead} courses={courses} onClose={() => { setOpen(null); router.refresh() }} />}
    </div>
  )
}

const PersonLink = ({ id, on, className, children }: { id: string; on: boolean; className: string; children: React.ReactNode }) => (on ? <Link href={`/team/${id}`} className={className}>{children}</Link> : <span className={className.replace('text-blue-text', '').replace('hover:underline', '')}>{children}</span>)

export function TaskRow({ t, who, busy, onDone, onUndo, onOpen, lead }: { t: Task; who?: string; busy: boolean; onDone: () => void; onUndo?: () => void; onOpen?: () => void; lead?: { id: string; name: string } }) {
  const done = t.status === 'completed' || t.status === 'cancelled'
  const due = done ? null : dueState(t.due_at); const home = taskHome(t)
  return (
    <li className={`card flex items-start gap-3 p-3.5 ${due === 'overdue' ? 'border-l-4 border-l-bad' : ''}`}>
      {home && !done ? <Link href={home.href} aria-label={`Open in ${home.label}: ${t.title}`} title={`Open in ${home.label}`} className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-line text-blue-text hover:border-blue"><ArrowUpRight size={16} /></Link> : <button disabled={busy || done} onClick={onDone} aria-label={done ? 'Done' : `Mark done: ${t.title}`} className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-2 ${done ? 'border-ok bg-ok text-white' : 'border-line hover:border-ok'}`}>{done && <Check size={16} />}</button>}
      <div className="min-w-0 flex-1">
        {home ? <Link href={home.href} className={`text-left font-medium hover:underline ${done ? 'text-muted line-through' : ''}`}>{t.title}</Link> : onOpen ? <button onClick={onOpen} className={`text-left font-medium hover:underline ${done ? 'text-muted line-through' : ''}`}>{t.title}</button> : <p className={`font-medium ${done ? 'text-muted line-through' : ''}`}>{t.title}</p>}
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted">
          <span>{t.type}</span>{who && <span>· {who}</span>}
          {t.due_at && <span className={due === 'overdue' ? 'font-semibold text-bad' : due === 'today' ? 'font-semibold text-warn' : ''}>· {shortWhen(t.due_at)}</span>}
          {t.status === 'submitted' && <span className="font-semibold text-blue-text">· Waiting for review</span>}
          {t.status === 'blocked' && <span className="font-semibold text-bad">· Blocked</span>}
          {t.proof_required && t.status !== 'completed' && <span>· Proof needed</span>}
        </p>
        {lead && <Link href={`/leads/${lead.id}`} className="mt-1 inline-block rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-blue-text">{lead.name.replace('[Sample] ', '')}</Link>}
      </div>
      {t.status === 'completed' && !home && onUndo && <button disabled={busy} onClick={onUndo} aria-label={`Undo, not done: ${t.title}`} className={button('secondary', 'sm') + ' shrink-0'}><Undo2 size={16} /> Undo</button>}
    </li>
  )
}

function EditLead({ lead, courses, onClose }: { lead: Lead; courses: string[]; onClose: () => void }) {
  const [busy, start] = useTransition(); const toast = useToast(); const [err, setErr] = useState('')
  const f = (k: keyof Lead, label: string, mode?: 'numeric' | 'decimal' | 'tel' | 'email') => <Field label={label}><Input name={k} defaultValue={String(lead[k] ?? '')} inputMode={mode} /></Field>
  return (
    <Sheet title="Edit lead" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const p = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; start(async () => { const r = await updateLead(lead.id, p); if (r?.ok) { toast(r); onClose() } else setErr(r?.message ?? '') }) }}>
        {f('full_name', 'Name')}{f('mobile', 'Mobile', 'tel')}{f('whatsapp', 'WhatsApp', 'tel')}{f('email', 'Email', 'email')}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Course"><select name="course" defaultValue={lead.course ?? ''} className={inputClass}>{courses.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Source"><select name="source" defaultValue={lead.source} className={inputClass}>{SOURCES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Priority"><select name="priority" defaultValue={lead.priority} className={inputClass}><option value="hot">Hot</option><option value="warm">Warm</option><option value="cold">Cold</option></select></Field>
          <Field label="Prefers"><select name="preferred_channel" defaultValue={lead.preferred_channel} className={inputClass}><option>Call</option><option>WhatsApp</option><option>Email</option></select></Field>
          {f('city', 'City')}{f('state', 'State')}{f('graduation_year', 'Graduation year', 'numeric')}{f('experience_years', 'Experience (yrs)', 'decimal')}
        </div>
        {f('current_profile', 'Current role')}{f('current_company', 'Company')}
        {err && <p role="alert" className="text-sm font-medium text-bad">{err}</p>}
        <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Saving...' : 'Save'}</button>
      </form>
    </Sheet>
  )
}
