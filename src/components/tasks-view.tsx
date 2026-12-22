'use client'

import { Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { setTaskStatus, snoozeTask } from '@/lib/lead-actions'
import { chipTime, dueState, istToIso, type Task } from '@/lib/leads'
import { Sheet, useToast } from './client'
import { AddTask } from './lead-forms'
import { TaskRow } from './lead-page'
import { Avatar, button, Empty, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string; is_active: boolean }
const SEG = ['Today', 'Overdue', 'Upcoming', 'Done'] as const

export function TasksView({ tasks, people, leads, me }: { tasks: Task[]; people: Person[]; leads: Record<string, string>; me: { id: string; role: string } }) {
  const router = useRouter(); const toast = useToast(); const [busy, start] = useTransition()
  const boss = me.role !== 'caller'
  const [scope, setScope] = useState<'mine' | 'team'>('mine'); const [seg, setSeg] = useState<(typeof SEG)[number]>('Today')
  const [adding, setAdding] = useState(false); const [open, setOpen] = useState<Task | null>(null)
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const active = (t: Task) => !['completed', 'cancelled'].includes(t.status)
  const pool = tasks.filter((t) => (scope === 'mine' ? t.assignee_id === me.id : t.assignee_id !== me.id))
  const by = { Today: pool.filter((t) => active(t) && dueState(t.due_at) === 'today'), Overdue: pool.filter((t) => active(t) && dueState(t.due_at) === 'overdue'),
    Upcoming: pool.filter((t) => active(t) && (!t.due_at || dueState(t.due_at) === 'later')), Done: pool.filter((t) => !active(t)).reverse().slice(0, 100) }
  const review = tasks.filter((t) => t.status === 'submitted' && t.assignee_id !== me.id)
  const team = people.filter((p) => p.is_active)
  const done = (t: Task) => setOpen(t)
  const groups = scope === 'team' ? Object.entries(by[seg].reduce<Record<string, Task[]>>((g, t) => ((g[t.assignee_id] ??= []).push(t), g), {})) : [['', by[seg]] as [string, Task[]]]

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">Tasks</h1>
        {boss && <div className="flex rounded-[10px] border border-line bg-surface p-1">{(['mine', 'team'] as const).map((s) => <button key={s} onClick={() => setScope(s)} aria-pressed={scope === s} className={`h-9 rounded-lg px-3 text-sm font-semibold ${scope === s ? 'bg-tint text-blue-text' : 'text-muted'}`}>{s === 'mine' ? 'My tasks' : 'Team tasks'}</button>)}</div>}
        <button onClick={() => setAdding(true)} className={button('primary', 'sm')}><Plus size={18} /> Add task</button>
      </div>
      {boss && review.length > 0 && (
        <section className="mb-4 rounded-xl bg-tint p-3">
          <h2 className="mb-2 text-sm font-semibold text-blue-text">{review.length} waiting for your review</h2>
          <ul className="space-y-2">{review.map((t) => <li key={t.id}><button onClick={() => setOpen(t)} className="card w-full p-3 text-left"><span className="font-medium">{t.title}</span><span className="block text-sm text-muted">{name[t.assignee_id]} · Proof: {t.proof}</span></button></li>)}</ul>
        </section>
      )}
      <div role="tablist" className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-line/50 p-1">
        {SEG.map((s) => <button key={s} role="tab" aria-selected={seg === s} onClick={() => setSeg(s)} className={`h-10 rounded-lg text-sm font-semibold ${seg === s ? 'bg-surface shadow-card' : 'text-muted'} ${s === 'Overdue' && by.Overdue.length ? 'text-bad' : ''}`}>{s} {s !== 'Done' && by[s].length > 0 && by[s].length}</button>)}
      </div>
      {!by[seg].length ? (
        <Empty icon={<Plus size={24} />} title={seg === 'Overdue' ? 'Nothing overdue' : seg === 'Done' ? 'Nothing finished yet' : 'No tasks here'} text={seg === 'Today' ? 'No tasks due today. Great work, or check Upcoming.' : 'Tasks from calls and from your team show up here.'} />
      ) : groups.map(([who, list]) => (
        <section key={who} className="mb-4">
          {who && <h2 className="mb-2 flex items-center gap-2 font-semibold"><Avatar name={name[who] ?? '?'} size={28} />{name[who]} <span className="text-sm font-normal text-muted">{list.length}</span></h2>}
          <ul className="space-y-2">{list.map((t) => <TaskRow key={t.id} t={t} who={scope === 'team' ? undefined : t.assigner_id && t.assigner_id !== me.id ? `from ${name[t.assigner_id]}` : undefined} busy={busy} onDone={() => done(t)} lead={t.lead_id ? { id: t.lead_id, name: leads[t.lead_id] ?? 'Lead' } : undefined} />)}</ul>
        </section>
      ))}
      {adding && <AddTask people={team} meId={me.id} onClose={() => setAdding(false)} />}
      {open && <TaskSheet t={open} meId={me.id} who={name[open.assignee_id]} onClose={() => setOpen(null)} run={(fn) => start(async () => { const r = await fn(); toast(r); setOpen(null); router.refresh() })} />}
    </>
  )
}

function TaskSheet({ t, meId, who, onClose, run }: { t: Task; meId: string; who?: string; onClose: () => void; run: (fn: () => Promise<{ ok: boolean; message: string } | null>) => void }) {
  const [text, setText] = useState('')
  const mine = t.assignee_id === meId
  const reviewing = t.status === 'submitted' && !mine
  return (
    <Sheet title={t.title} onClose={onClose}>
      <p className="mb-3 text-sm text-muted">{t.type} · {mine ? 'Your task' : `For ${who}`}{t.description && <><br />{t.description}</>}</p>
      {t.review_comment && <p className="mb-3 rounded-lg bg-warn-bg p-3 text-sm text-warn">Sent back: {t.review_comment}</p>}
      {reviewing ? (
        <>
          <p className="mb-3 rounded-lg bg-tint p-3 text-sm">Proof: {t.proof}</p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Comment (needed to send back)" className={inputClass + ' h-auto py-2'} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button disabled={!text.trim()} onClick={() => run(() => setTaskStatus(t.id, 'in_progress', text))} className={button('secondary')}>Send back</button>
            <button onClick={() => run(() => setTaskStatus(t.id, 'completed'))} className={button()}>Approve</button>
          </div>
        </>
      ) : (
        <>
          {t.proof_required && mine && <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Proof of work: paste a link or write what you did" className={inputClass + ' mb-3 h-auto py-2'} />}
          <button onClick={() => run(() => setTaskStatus(t.id, 'completed', text))} className={button() + ' w-full'}>{t.proof_required && mine ? 'Send for review' : 'Mark done'}</button>
          {mine && <div className="mt-2 grid grid-cols-3 gap-2">
            <button onClick={() => run(() => snoozeTask(t.id, istToIso(chipTime('2h'))))} className={button('secondary', 'sm')}>+2 hrs</button>
            <button onClick={() => run(() => snoozeTask(t.id, istToIso(chipTime('tom11'))))} className={button('secondary', 'sm')}>Tomorrow</button>
            <button onClick={() => { const r = prompt('What is blocking you?'); if (r) run(() => setTaskStatus(t.id, 'blocked', r)) }} className={button('secondary', 'sm')}>Blocked</button>
          </div>}
          {!mine && <button onClick={() => run(() => setTaskStatus(t.id, 'cancelled', 'Cancelled'))} className={button('ghost', 'sm') + ' mt-2 w-full'}>Cancel task</button>}
        </>
      )}
    </Sheet>
  )
}
