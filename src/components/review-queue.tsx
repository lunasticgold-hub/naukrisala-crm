'use client'

import { ArrowRight, Check, CheckCheck, CircleCheckBig, Pencil, Quote, Undo2, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { reviewTasks } from '@/lib/lead-actions'
import { isoToIst, istToIso, shortWhen, type Task } from '@/lib/leads'
import { Sheet, useToast } from './client'
import { Avatar, button, Empty, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string }
type Meeting = { id: string; title: string; starts_at: string }
type Act = { kind: 'edit' | 'send_back' | 'reject'; ids: string[] }
const PRI: Record<string, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' }

export function ReviewQueue({ tasks, people, meetings, leads }: { tasks: Task[]; people: Person[]; meetings: Record<string, Meeting>; leads: Record<string, string> }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [picked, setPicked] = useState<string[]>([]); const [act, setAct] = useState<Act | null>(null); const [gone, setGone] = useState<string[]>([])
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const list = tasks.filter((t) => !gone.includes(t.id))
  const groups: [string, Task[]][] = []
  for (const t of list) { const k = t.source_meeting_id ?? ''; const g = groups.find(([x]) => x === k && k); if (g) g[1].push(t); else groups.push([k, [t]]) }
  const run = (ids: string[], action: 'approve' | 'send_back' | 'reject', comment?: string, patch?: Record<string, string>) => go(async () => {
    const r = await reviewTasks(ids, action, comment, patch); toast(r)
    if (r?.ok) { setGone((g) => [...g, ...ids]); setPicked((p) => p.filter((x) => !ids.includes(x))); setAct(null); router.refresh() }
  })
  const pick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  return (
    <div className="mx-auto max-w-3xl pb-24">
      <div className="mb-1 flex items-center gap-2"><h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">Review queue <span className="text-base font-medium text-muted">{list.length}</span></h1>
        <Link href="/tasks" className={button('ghost', 'sm')}>All tasks</Link></div>
      <p className="mb-4 text-sm text-muted">Tasks given by Managers, Callers and the note taker go live only after you approve. On phone: swipe right to approve, left to reject.</p>
      {!list.length ? <Empty icon={<CircleCheckBig size={24} />} title="All caught up." text="No tasks waiting for your review." action={{ href: '/tasks', label: 'Go to Tasks' }} /> : groups.map(([mid, ts]) => (
        <section key={mid || ts[0].id} className={mid ? 'mb-5 rounded-2xl border border-line bg-surface/50 p-3' : 'mb-3'}>
          {mid && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="mr-auto min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-muted">From meeting</p>
                <Link href={`/meetings/${mid}`} className="font-semibold hover:underline">{meetings[mid]?.title ?? 'Meeting'}</Link> <span className="text-sm text-muted">{meetings[mid] && shortWhen(meetings[mid].starts_at)}</span></div>
              <button disabled={busy} onClick={() => run(ts.map((t) => t.id), 'approve')} className={button('primary', 'sm')}><CheckCheck size={18} /> Approve all {ts.length}</button>
            </div>
          )}
          <ul className="space-y-3">{ts.map((t) => (
            <Card key={t.id} t={t} name={name} lead={t.lead_id ? leads[t.lead_id] : undefined} picked={picked.includes(t.id)} busy={busy} onPick={() => pick(t.id)}
              onApprove={() => run([t.id], 'approve')} onAct={(kind) => setAct({ kind, ids: [t.id] })} />
          ))}</ul>
        </section>
      ))}
      {picked.length > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-30 flex items-center gap-2 border-t border-line bg-surface p-3 sm:bottom-0 lg:left-[var(--side,0px)]">
          <span className="mr-auto text-sm font-semibold">{picked.length} selected</span>
          <button onClick={() => setAct({ kind: 'reject', ids: picked })} className={button('secondary', 'sm')}>Reject</button>
          <button disabled={busy} onClick={() => run(picked, 'approve')} className={button('primary', 'sm')}><Check size={18} /> Approve {picked.length}</button>
        </div>
      )}
      {act && <ActSheet act={act} task={tasks.find((t) => t.id === act.ids[0])!} people={people} busy={busy} onClose={() => setAct(null)} run={run} />}
    </div>
  )
}

function Card({ t, name, lead, picked, busy, onPick, onApprove, onAct }: { t: Task; name: Record<string, string>; lead?: string; picked: boolean; busy: boolean; onPick: () => void; onApprove: () => void; onAct: (k: Act['kind']) => void }) {
  const x0 = useRef<number | null>(null); const [dx, setDx] = useState(0)
  const late = t.due_at && new Date(t.due_at) < new Date()
  return (
    <li className="relative overflow-hidden rounded-xl">
      <div aria-hidden className={`absolute inset-0 flex items-center px-5 text-sm font-bold text-white ${dx > 0 ? 'justify-start bg-ok' : 'justify-end bg-bad'}`}>{dx > 0 ? 'Approve' : 'Reject'}</div>
      <article className={`card relative p-4 transition-transform ${picked ? 'ring-2 ring-blue' : ''}`} style={{ transform: `translateX(${dx}px)` }}
        onTouchStart={(e) => { x0.current = e.touches[0].clientX }} onTouchMove={(e) => { if (x0.current !== null) setDx(Math.max(-120, Math.min(120, e.touches[0].clientX - x0.current))) }}
        onTouchEnd={() => { if (dx > 90) onApprove(); else if (dx < -90) onAct('reject'); setDx(0); x0.current = null }}>
        <div className="flex items-start gap-3">
          <input type="checkbox" checked={picked} onChange={onPick} aria-label={`Select ${t.title}`} className="mt-1 size-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t.title}</p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted">
              {t.source_type === 'meeting' ? <span>Note taker</span> : <><Avatar name={name[t.assigner_id ?? ''] ?? '?'} size={22} /> {name[t.assigner_id ?? ''] ?? 'Someone'}</>}
              <ArrowRight size={14} aria-label="to" /><Avatar name={name[t.assignee_id] ?? '?'} size={22} /> <b className="text-ink">{name[t.assignee_id] ?? '?'}</b>
            </p>
            <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted">
              <span className={late ? 'font-semibold text-bad' : ''}>{t.due_at ? `Due ${shortWhen(t.due_at)}${late ? ' (already passed: set a new time)' : ''}` : 'No due date: Admin to set'}</span>
              <span>· {PRI[t.priority]}</span><span>· sent {shortWhen(t.submitted_at)}</span>
              {Date.now() - new Date(t.submitted_at).getTime() > 864e5 && <span className="font-semibold text-bad">· waiting over 24 hrs</span>}
            </p>
            {t.needs_confirmation && <p className="mt-1 text-xs font-semibold text-warn">Needs Admin confirmation (owner or deadline unclear)</p>}
            {t.source_quote && <p className="mt-2 flex gap-1.5 rounded-lg bg-tint/60 p-2 text-sm italic"><Quote size={14} className="mt-0.5 shrink-0" aria-hidden />{t.source_quote}{t.source_ts != null && <span className="not-italic text-muted"> · {Math.floor(t.source_ts / 60)}:{String(t.source_ts % 60).padStart(2, '0')}</span>}</p>}
            {t.description && <p className="mt-1 text-sm">{t.description}</p>}
            {lead && t.lead_id && <Link href={`/leads/${t.lead_id}`} className="mt-2 inline-block rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-blue-text">{lead.replace('[Sample] ', '')}</Link>}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-[2fr_1fr_1fr_1fr] gap-2">
          <button disabled={busy} onClick={late ? () => onAct('edit') : onApprove} className={button('primary', 'sm') + ' !bg-[#1F9D55] !text-white'}><Check size={18} /> Approve</button>
          <button onClick={() => onAct('edit')} aria-label="Edit then approve" className={button('secondary', 'sm')}><Pencil size={16} /><span className="max-sm:sr-only">Edit</span></button>
          <button onClick={() => onAct('send_back')} aria-label="Send back" className={button('secondary', 'sm')}><Undo2 size={16} /><span className="max-sm:sr-only">Back</span></button>
          <button onClick={() => onAct('reject')} aria-label="Reject" className={button('secondary', 'sm')}><X size={16} /><span className="max-sm:sr-only">Reject</span></button>
        </div>
      </article>
    </li>
  )
}

function ActSheet({ act, task, people, busy, onClose, run }: { act: Act; task: Task; people: Person[]; busy: boolean; onClose: () => void; run: (ids: string[], a: 'approve' | 'send_back' | 'reject', c?: string, p?: Record<string, string>) => void }) {
  const [text, setText] = useState(''); const [title, setTitle] = useState(task.title); const [who, setWho] = useState(task.assignee_id)
  const [due, setDue] = useState(task.due_at && new Date(task.due_at) > new Date() ? isoToIst(task.due_at) : ''); const [pri, setPri] = useState(task.priority)
  const many = act.ids.length > 1
  if (act.kind === 'edit') return (
    <Sheet title="Edit and approve" onClose={onClose}>
      {task.due_at && new Date(task.due_at) < new Date() && <p className="mb-3 rounded-lg bg-warn-bg p-3 text-sm text-warn">The original due time has passed. Set a new one.</p>}
      <label className="mb-1 block text-sm font-medium" htmlFor="ea-t">Task</label><input id="ea-t" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass + ' mb-3'} />
      <label className="mb-1 block text-sm font-medium" htmlFor="ea-w">Give to</label>
      <select id="ea-w" value={who} onChange={(e) => setWho(e.target.value)} className={inputClass + ' mb-3'}>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.role === 'admin' ? 'Admin' : p.role === 'manager' ? 'Manager' : 'Caller'})</option>)}</select>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <div><label className="mb-1 block text-sm font-medium" htmlFor="ea-d">Due</label><input id="ea-d" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} /></div>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="ea-p">Priority</label><select id="ea-p" value={pri} onChange={(e) => setPri(e.target.value as Task['priority'])} className={inputClass}>{Object.entries(PRI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      </div>
      <button disabled={busy} onClick={() => run(act.ids, 'approve', undefined, { title, assignee_id: who, priority: pri, due_at: due ? istToIso(due) : '' })} className={button() + ' w-full'}>Approve with changes</button>
    </Sheet>
  )
  const reject = act.kind === 'reject'
  return (
    <Sheet title={reject ? (many ? `Reject ${act.ids.length} tasks?` : 'Reject this task?') : 'Send back to the person who gave it'} onClose={onClose}>
      {!many && <p className="mb-3 font-medium">{task.title}</p>}
      <div className="mb-3 flex flex-wrap gap-2">{(reject ? ['Not needed', 'Already done', 'Wrong person', 'Not a priority now'] : ['Add a due date', 'Make it clearer', 'Give it to someone else', 'Split into smaller tasks']).map((c) =>
        <button key={c} type="button" onClick={() => setText(c)} className={`min-h-11 rounded-full border px-3 text-sm ${text === c ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>{c}</button>)}</div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label={reject ? 'Reason' : 'What should change'} placeholder={reject ? 'Reason (the person who gave it will see this)' : 'What should change?'} className={inputClass + ' mb-4 h-auto py-2'} />
      <button disabled={busy || !text.trim()} onClick={() => run(act.ids, act.kind as 'send_back' | 'reject', text)} className={button(reject ? 'danger' : 'primary') + ' w-full'}>{reject ? 'Reject' : 'Send back'}</button>
    </Sheet>
  )
}
