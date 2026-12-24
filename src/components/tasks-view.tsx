'use client'

import { ClipboardCheck, Plus, Undo2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { BOARD_COLS, type BoardTask, type Dept } from '@/lib/workspace'
import { BoardSummary, TaskDetail } from './task-detail'
import { resubmitTask, setTaskStatus, undoTask, snoozeTask } from '@/lib/lead-actions'
import { chipTime, dueState, isLive, isoToIst, istToIso, shortWhen, taskHome, taskState, type Task } from '@/lib/leads'
import { Sheet, useToast } from './client'
import { AddTask } from './lead-forms'
import { TaskRow } from './lead-page'
import { Avatar, button, Empty, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string }
const SEG = ['Today', 'Overdue', 'Upcoming', 'Done'] as const
const SENT = [['pending', 'Waiting review'], ['live', 'Live'], ['done', 'Completed'], ['sent_back', 'Sent back'], ['rejected', 'Not approved']] as const

export function TaskState({ t }: { t: Pick<Task, 'approval_status' | 'status'> }) {
  const s = taskState(t)
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
}

export function TasksView({ tasks, people, leads, me, start, board, depts, openId }: { tasks: Task[]; people: Person[]; leads: Record<string, string>; me: { id: string; role: string }; start: 'mine' | 'sent' | 'team'; board: BoardTask[]; depts: Dept[]; openId?: string }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const boss = me.role !== 'caller'; const admin = me.role === 'admin'
  const [scope, setScope] = useState(start); const [seg, setSeg] = useState<(typeof SEG)[number]>('Today'); const [sent, setSent] = useState<(typeof SENT)[number][0]>('pending')
  const [adding, setAdding] = useState(false); const [open, setOpen] = useState<Task | null>(null); const [fix, setFix] = useState<Task | null>(null)
  const [detail, setDetail] = useState<string | null>(openId ?? null); const [peek, setPeek] = useState<BoardTask | null>(null)
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const adminName = people.find((p) => p.role === 'admin')?.full_name.split(' ')[0]
  const active = (t: Task) => !['completed', 'cancelled'].includes(t.status)
  const live = tasks.filter(isLive)
  const pool = live.filter((t) => t.assignee_id === me.id)
  const by = { Today: pool.filter((t) => active(t) && dueState(t.due_at) === 'today'), Overdue: pool.filter((t) => active(t) && dueState(t.due_at) === 'overdue'),
    Upcoming: pool.filter((t) => active(t) && (!t.due_at || dueState(t.due_at) === 'later')), Done: pool.filter((t) => !active(t)).reverse().slice(0, 100) }
  const mineSent = tasks.filter((t) => t.assigner_id === me.id && t.assignee_id !== me.id)
  const sentBy = { pending: mineSent.filter((t) => t.approval_status === 'pending'), live: mineSent.filter((t) => isLive(t) && active(t)), done: mineSent.filter((t) => isLive(t) && t.status === 'completed'),
    sent_back: mineSent.filter((t) => t.approval_status === 'sent_back'), rejected: mineSent.filter((t) => t.approval_status === 'rejected') }
  const review = live.filter((t) => t.status === 'submitted' && !taskHome(t) && t.assignee_id !== me.id && (t.assigner_id === me.id || admin))
  const pendingAll = tasks.filter((t) => t.approval_status === 'pending').length
  const groups = [['', by[seg]] as [string, Task[]]]
  const run = (fn: () => Promise<{ ok: boolean; message: string } | null>) => go(async () => { const r = await fn(); toast(r); setOpen(null); setFix(null); router.refresh() })
  const lead = (t: Task) => (t.lead_id ? { id: t.lead_id, name: leads[t.lead_id] ?? 'Lead' } : undefined)
  const tabs: [typeof scope, string, number?][] = [['mine', 'My tasks'], ['sent', 'Assigned by me', sentBy.pending.length + sentBy.sent_back.length], ['team', boss ? 'Team board' : 'My department']]

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">Tasks</h1>
        {admin && <Link href="/tasks/review" className={button('secondary', 'sm')}><ClipboardCheck size={18} /> Review queue{pendingAll > 0 && <span className="rounded-full bg-violet-600 px-2 text-xs font-bold text-white">{pendingAll}</span>}</Link>}
        <button onClick={() => setAdding(true)} className={button('primary', 'sm')}><Plus size={18} /> Task</button>
      </div>
      <div className="mb-4 flex rounded-[10px] border border-line bg-surface p-1">
        {tabs.map(([s, l, n]) => <button key={s} onClick={() => setScope(s)} aria-pressed={scope === s} className={`h-10 flex-1 rounded-lg px-2 text-sm font-semibold ${scope === s ? 'bg-tint text-blue-text' : 'text-muted'}`}>{l}{n ? ` (${n})` : ''}</button>)}
      </div>

      {scope === 'team' ? <Board rows={board} depts={depts} people={people} me={me} onOpen={(t) => (t.full_access ? setDetail(t.id) : setPeek(t))} /> : scope === 'mine' ? (
        <>
          {review.length > 0 && (
            <section className="mb-4 rounded-xl bg-tint p-3">
              <h2 className="mb-2 text-sm font-semibold text-blue-text">{review.length} proof of work to check</h2>
              <ul className="space-y-2">{review.map((t) => <li key={t.id}><button onClick={() => setOpen(t)} className="card w-full p-3 text-left"><span className="font-medium">{t.title}</span><span className="block break-words text-sm text-muted">{name[t.assignee_id]} · Proof: {t.proof}</span></button></li>)}</ul>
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
              <ul className="space-y-2">{list.map((t) => <TaskRow key={t.id} t={t} busy={busy} onDone={() => setOpen(t)} onUndo={() => run(() => undoTask(t.id))} onOpen={() => setDetail(t.id)} lead={lead(t)}
                who={t.assigner_id && t.assigner_id !== me.id ? `from ${name[t.assigner_id] ?? 'team'}` : t.source_type === 'meeting' ? 'from a meeting' : undefined} />)}</ul>
            </section>
          ))}
        </>
      ) : (
        <>
          <div className="scrollbar-none -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            {SENT.map(([k, l]) => <button key={k} onClick={() => setSent(k)} aria-pressed={sent === k} className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold ${sent === k ? 'bg-blue text-on-blue' : 'border border-line bg-surface'}`}>{l} {sentBy[k].length}</button>)}
          </div>
          {!sentBy[sent].length ? <Empty icon={<Plus size={24} />} title="Nothing here" text="Tasks you give to others show up here, so you can track them." /> : (
            <ul className="space-y-2">{sentBy[sent].map((t) => (
              <li key={t.id} className="card p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2"><button onClick={() => isLive(t) && setDetail(t.id)} className="text-left font-medium">{t.title}</button><TaskState t={t} /></div>
                <p className="mt-1 text-sm text-muted">To {name[t.assignee_id] ?? 'team member'}{t.due_at && ` · due ${shortWhen(t.due_at)}`}</p>
                {t.approval_status === 'pending' && <p className="mt-1 text-sm text-violet-700 dark:text-violet-300">Waiting for {adminName ?? 'Admin'}'s review since {shortWhen(t.submitted_at)}</p>}
                {t.admin_comment && t.approval_status !== 'pending' && <p className="mt-2 rounded-lg bg-warn-bg p-2 text-sm text-warn">{adminName ?? 'Admin'}: {t.admin_comment}</p>}
                <div className="mt-2 flex gap-2">
                  {t.approval_status === 'sent_back' && <button onClick={() => setFix(t)} className={button('primary', 'sm')}>Edit and resend</button>}
                  {t.approval_status === 'pending' && <button disabled={busy} onClick={() => run(() => setTaskStatus(t.id, 'cancelled'))} className={button('ghost', 'sm')}>Withdraw</button>}
                  {isLive(t) && t.status === 'submitted' && !taskHome(t) && <button onClick={() => setOpen(t)} className={button('secondary', 'sm')}>Check proof</button>}
                  {isLive(t) && t.status === 'completed' && !taskHome(t) && <button disabled={busy} onClick={() => run(() => undoTask(t.id))} aria-label={`Undo, not done: ${t.title}`} className={button('secondary', 'sm')}><Undo2 size={16} /> Undo</button>}
                </div>
              </li>))}</ul>
          )}
        </>
      )}
      {adding && <AddTask people={people} meId={me.id} meRole={me.role} adminName={adminName} onClose={() => setAdding(false)} />}
      {open && <TaskSheet t={open} meId={me.id} who={name[open.assignee_id]} onClose={() => setOpen(null)} run={run} />}
      {detail && <TaskDetail id={detail} me={me} people={people} depts={depts} onClose={() => { setDetail(null); if (openId) router.replace('/tasks') }} />}
      {peek && <BoardSummary t={peek} onClose={() => setPeek(null)} />}
      {fix && <Resend t={fix} people={people} onClose={() => setFix(null)} run={run} />}
    </>
  )
}

function Resend({ t, people, onClose, run }: { t: Task; people: Person[]; onClose: () => void; run: (fn: () => Promise<{ ok: boolean; message: string } | null>) => void }) {
  const [title, setTitle] = useState(t.title); const [who, setWho] = useState(t.assignee_id); const [due, setDue] = useState(t.due_at ? isoToIst(t.due_at) : '')
  return (
    <Sheet title="Edit and resend" onClose={onClose}>
      {t.admin_comment && <p className="mb-3 rounded-lg bg-warn-bg p-3 text-sm text-warn">Admin said: {t.admin_comment}</p>}
      <label className="mb-1 block text-sm font-medium" htmlFor="rs-t">Task</label><input id="rs-t" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass + ' mb-3'} />
      <label className="mb-1 block text-sm font-medium" htmlFor="rs-w">Give to</label>
      <select id="rs-w" value={who} onChange={(e) => setWho(e.target.value)} className={inputClass + ' mb-3'}>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
      <label className="mb-1 block text-sm font-medium" htmlFor="rs-d">Due</label><input id="rs-d" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass + ' mb-4'} />
      <button onClick={() => run(() => resubmitTask(t.id, { title, assignee_id: who, due_at: due ? istToIso(due) : '' }))} className={button() + ' w-full'}>Send for Review</button>
    </Sheet>
  )
}

function TaskSheet({ t, meId, who, onClose, run }: { t: Task; meId: string; who?: string; onClose: () => void; run: (fn: () => Promise<{ ok: boolean; message: string } | null>) => void }) {
  const [text, setText] = useState('')
  const mine = t.assignee_id === meId
  const reviewing = t.status === 'submitted' && !mine
  return (
    <Sheet title={t.title} onClose={onClose}>
      <p className="mb-3 text-sm text-muted">{t.type} · {mine ? 'Your task' : `For ${who}`}{t.description && <><br />{t.description}</>}</p>
      {t.source_quote && <blockquote className="mb-3 border-l-4 border-blue pl-3 text-sm italic">“{t.source_quote}”</blockquote>}
      {t.review_comment && <p className="mb-3 rounded-lg bg-warn-bg p-3 text-sm text-warn">Sent back: {t.review_comment}</p>}
      {reviewing ? (
        <>
          <p className="mb-3 break-words rounded-lg bg-tint p-3 text-sm">Proof: {t.proof}</p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Comment (needed to send back)" className={inputClass + ' h-auto py-2'} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button disabled={!text.trim()} onClick={() => run(() => setTaskStatus(t.id, 'in_progress', text))} className={button('secondary')}>Send back</button>
            <button onClick={() => run(() => setTaskStatus(t.id, 'completed'))} className={button()}>Approve proof</button>
          </div>
        </>
      ) : (
        <>
          {t.proof_required && mine && <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Proof of work: paste a link or write what you did" className={inputClass + ' mb-3 h-auto py-2'} />}
          <button onClick={() => run(() => setTaskStatus(t.id, 'completed', text))} className={button() + ' w-full'}>{t.proof_required && mine ? 'Send proof' : 'Mark done'}</button>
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

/** Kanban of everyone's live work: titles and status for the whole team; details for those allowed. Drag on laptops, tap on phones. */
export function Board({ rows, depts, people, me, onOpen }: { rows: BoardTask[]; depts: Dept[]; people: Person[]; me: { id: string; role: string }; onOpen: (t: BoardTask) => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [dept, setDept] = useState(''); const [who, setWho] = useState(''); const [q, setQ] = useState(''); const [drag, setDrag] = useState<string | null>(null); const [col, setCol] = useState<BoardTask['status']>('in_progress')
  const short = Object.fromEntries(depts.map((d) => [d.id, d]))
  const list = useMemo(() => rows.filter((t) => (!dept || t.department_id === dept) && (!who || t.assignee_id === who) && (!q.trim() || t.title.toLowerCase().includes(q.trim().toLowerCase()))), [rows, dept, who, q])
  const can = (t: BoardTask) => t.full_access && (t.assignee_id === me.id || me.role !== 'caller')
  const move = (id: string, to: BoardTask['status']) => {
    const t = rows.find((x) => x.id === id); if (!t || t.status === to) return
    if (!can(t)) { toast({ ok: false, message: 'Only the person, the one who gave it, their managers or Admin can move this task.' }); return }
    if (to === 'submitted') { onOpen(t); return }
    let why: string | null = null
    if (to === 'blocked') { why = prompt('What is blocking it?'); if (!why) return }
    go(async () => { const r = await setTaskStatus(id, to, why ?? undefined); toast(r); router.refresh() })
  }
  const card = (t: BoardTask) => (
    <li key={t.id} draggable={can(t)} onDragStart={() => setDrag(t.id)} onDragEnd={() => setDrag(null)}>
      <button onClick={() => onOpen(t)} className={`card w-full p-3 text-left hover:border-blue ${drag === t.id ? 'opacity-50' : ''}`}>
        <span className="block break-words text-sm font-semibold">{t.title}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1"><Avatar name={t.assignee_name} size={18} />{t.assignee_name.split(' ')[0]}</span>
          {t.department_id && short[t.department_id] && <span className="inline-flex items-center gap-1"><span aria-hidden className="size-1.5 rounded-full" style={{ background: short[t.department_id].colour }} />{short[t.department_id].short}</span>}
          {t.due_at && t.status !== 'completed' && <span className={new Date(t.due_at) < new Date() ? 'font-semibold text-bad' : ''}>{shortWhen(t.due_at)}</span>}
          {(t.priority === 'urgent' || t.priority === 'high') && <span className="font-semibold text-bad">{t.priority === 'urgent' ? 'Urgent' : 'High'}</span>}
        </span>
        {t.progress_percent > 0 && t.status !== 'completed' && <span className="mt-2 block h-1 overflow-hidden rounded-full bg-line"><span className="block h-full bg-blue" style={{ width: `${t.progress_percent}%` }} /></span>}
        {t.block_reason && t.status === 'blocked' && <span className="mt-1.5 block text-xs text-bad">{t.block_reason}</span>}
      </button>
    </li>
  )
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department" className={inputClass + ' h-11 w-auto min-w-36 text-sm'}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.short}</option>)}</select>
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person" className={inputClass + ' h-11 w-auto min-w-36 text-sm'}><option value="">Everyone</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" aria-label="Search tasks" className={inputClass + ' h-11 w-full text-sm sm:w-48'} />
      </div>
      <div role="tablist" className="scrollbar-none -mx-4 mb-3 flex gap-1 overflow-x-auto px-4 lg:hidden">
        {BOARD_COLS.map(([k, l]) => { const c = list.filter((t) => t.status === k).length; return <button key={k} role="tab" aria-selected={col === k} onClick={() => setCol(k)} className={`h-10 shrink-0 rounded-full px-3.5 text-sm font-semibold ${col === k ? 'bg-blue text-on-blue' : 'border border-line bg-surface'} ${k === 'blocked' && c ? 'text-bad' : ''}`}>{l} {c}</button> })}
      </div>
      <ul className="space-y-2 lg:hidden">{list.filter((t) => t.status === col).map(card)}{!list.some((t) => t.status === col) && <li className="card p-4 text-sm text-muted">Nothing here.</li>}</ul>
      <div className={`hidden gap-3 lg:grid lg:grid-cols-5 ${busy ? 'opacity-70' : ''}`}>
        {BOARD_COLS.map(([k, l]) => { const items = list.filter((t) => t.status === k); return (
          <section key={k} aria-label={l} onDragOver={(e) => e.preventDefault()} onDrop={() => drag && move(drag, k)} className="min-w-0 rounded-xl bg-line/40 p-2">
            <h2 className={`mb-2 flex items-center justify-between px-1 text-sm font-semibold ${k === 'blocked' && items.length ? 'text-bad' : ''}`}>{l}<span className="text-muted">{items.length}</span></h2>
            <ul className="space-y-2">{items.map(card)}</ul>
          </section>) })}
      </div>
      <p className="mt-3 text-xs text-muted">Everyone sees titles and status. Private Finance/HR work is hidden. Drag a card to change its status (laptop), or tap it.</p>
    </div>
  )
}
