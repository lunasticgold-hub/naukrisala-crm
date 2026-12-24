'use client'

import { AtSign, BookOpen, Check, FileText, Link2, LoaderCircle, Lock, Paperclip, Send, Sparkles, Trash2, X, Undo2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { browserDb } from '@/lib/browser-supabase'
import { setTaskStatus, undoTask, snoozeTask } from '@/lib/lead-actions'
import { chipTime, istToIso, shortWhen, taskHome, taskState, type Task } from '@/lib/leads'
import { addComment, searchBrain, setProgress, setTaskMeta, taskDetail, type Comment } from '@/lib/workspace-actions'
import type { BrainHit, Dept } from '@/lib/workspace'
import { Sheet, useToast } from './client'
import { useBrain } from './brain-chat'
import { DeptChip } from './people-bits'
import { DeleteSheet } from './trash-ui'
import { Avatar, button, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string }
type Full = Task & { department_id: string | null; progress_percent: number; is_private: boolean; brain_page_id: string | null }

/** Everything about one task: status, progress, Brain page, comments with mentions, files and links. */
export function TaskDetail({ id, me, people, depts, onClose }: { id: string; me: { id: string; role: string }; people: Person[]; depts: Dept[]; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [d, setD] = useState<{ task: Full; comments: Comment[]; subtasks: { id: string; title: string; status: string; approval_status: string }[]; brain: { id: string; title: string } | null } | null | 'missing'>(null)
  const brain = useBrain(); const [view, setView] = useState(id); const [del, setDel] = useState(false)
  const [pct, setPct] = useState(0); const [text, setText] = useState('')
  const load = () => taskDetail(view).then((x) => { setD(x ? (x as never) : 'missing'); if (x) setPct((x.task as Full).progress_percent ?? 0) })
  useEffect(() => { void load() }, [view]) // eslint-disable-line react-hooks/exhaustive-deps
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const dept = Object.fromEntries(depts.map((x) => [x.id, x]))
  if (d === null) return <Sheet title="Task" onClose={onClose}><p className="flex items-center gap-2 py-6 text-muted"><LoaderCircle className="animate-spin" size={20} /> Loading…</p></Sheet>
  if (d === 'missing') return <Sheet title="Task" onClose={onClose}><p className="py-4 text-sm text-muted">This task is not available to you. It may be private, waiting for review, or removed.</p></Sheet>
  const t = d.task
  const mine = t.assignee_id === me.id
  const boss = t.assigner_id === me.id || me.role === 'admin' || (!mine && !t.is_private && me.role === 'manager')
  const home = taskHome(t); const canDelete = !home && (me.role === 'admin' || (me.role === 'manager' && !t.is_private))
  const live = t.approval_status === 'not_required' || t.approval_status === 'approved'
  const open = live && !['completed', 'cancelled'].includes(t.status)
  const st = taskState(t)
  const run = (fn: () => Promise<{ ok: boolean; message: string } | null>, close = false) => go(async () => { const r = await fn(); toast(r); if (r?.ok) { router.refresh(); if (close) onClose(); else await load() } })
  const reviewing = t.status === 'submitted' && !mine && boss

  return (
    <Sheet title={t.title} onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-sm">
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
        {t.department_id && dept[t.department_id] && <DeptChip d={dept[t.department_id]} />}
        {t.is_private && <span className="inline-flex items-center gap-1 rounded-full bg-warn-bg px-2 py-0.5 text-xs font-semibold text-warn"><Lock size={12} /> Private</span>}
        <span className="text-muted">· {t.priority === 'urgent' || t.priority === 'high' ? <b className="text-bad">{t.priority === 'urgent' ? 'Urgent' : 'High'}</b> : t.priority === 'low' ? 'Low' : 'Normal'} priority</span>
      </div>
      <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div><dt className="text-muted">For</dt><dd className="font-medium">{mine ? 'You' : name[t.assignee_id] ?? 'Team member'}</dd></div>
        <div><dt className="text-muted">From</dt><dd className="font-medium">{t.assigner_id ? (t.assigner_id === me.id ? 'You' : name[t.assigner_id] ?? 'Team') : 'CRM'}</dd></div>
        <div><dt className="text-muted">Due</dt><dd className="font-medium">{t.due_at ? shortWhen(t.due_at) : 'Not set'}</dd></div>
        <div><dt className="text-muted">Type</dt><dd className="font-medium">{t.type}</dd></div>
      </dl>
      {t.description && <p className="mb-3 whitespace-pre-line break-words text-sm">{t.description}</p>}
      {t.source_quote && <blockquote className="mb-3 border-l-4 border-blue pl-3 text-sm italic">“{t.source_quote}”</blockquote>}
      {t.block_reason && t.status === 'blocked' && <p className="mb-3 rounded-lg bg-bad-bg p-3 text-sm text-bad">Blocked: {t.block_reason}</p>}
      {t.review_comment && <p className="mb-3 rounded-lg bg-warn-bg p-3 text-sm text-warn">Sent back: {t.review_comment}</p>}

      {home ? <div className="mb-4"><Link href={home.href} onClick={onClose} className={button() + ' w-full'}>Open in {home.label}</Link><p className="mt-2 text-xs text-muted">Status and deadline change there, and this task follows.</p></div> : reviewing ? (
        <div className="mb-4 rounded-xl border border-line p-3">
          <p className="mb-2 break-words text-sm">Proof: {t.proof}</p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Comment (needed to send back)" className={inputClass + ' h-auto py-2'} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button disabled={!text.trim() || busy} onClick={() => run(() => setTaskStatus(t.id, 'in_progress', text))} className={button('secondary')}>Send back</button>
            <button disabled={busy} onClick={() => run(() => setTaskStatus(t.id, 'completed'), true)} className={button()}>Approve proof</button>
          </div>
        </div>
      ) : open && (mine || boss) ? (
        <div className="mb-4 space-y-3">
          <div>
            <label htmlFor="pct" className="mb-1 flex justify-between text-sm font-medium"><span>Progress</span><b className="tabular-nums">{pct}%</b></label>
            <div className="flex items-center gap-2">
              <input id="pct" type="range" min={0} max={100} step={10} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="h-11 flex-1 accent-[var(--blue)]" />
              <button disabled={busy || pct === t.progress_percent} onClick={() => run(() => setProgress(t.id, pct))} className={button('secondary', 'sm')}>Save</button>
            </div>
          </div>
          {t.proof_required && mine && <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Proof of work: paste a link or write what you did" className={inputClass + ' h-auto py-2'} />}
          <div className="grid grid-cols-2 gap-2">
            {t.status === 'todo' && <button disabled={busy} onClick={() => run(() => setTaskStatus(t.id, 'in_progress'))} className={button('secondary')}>Start</button>}
            {t.status === 'blocked' && <button disabled={busy} onClick={() => run(() => setTaskStatus(t.id, 'in_progress'))} className={button('secondary')}>Unblocked</button>}
            {t.status !== 'blocked' && <button disabled={busy} onClick={() => { const r = prompt('What is blocking you? Your manager and Admin will see it.'); if (r) run(() => setTaskStatus(t.id, 'blocked', r)) }} className={button('secondary')}>Blocked</button>}
            <button disabled={busy} onClick={() => run(() => setTaskStatus(t.id, 'completed', text), true)} className={button() + (t.status === 'in_progress' || t.status === 'blocked' ? ' col-span-2' : '')}>{t.proof_required && mine ? 'Send proof' : 'Mark done'}</button>
          </div>
          {mine && <div className="grid grid-cols-2 gap-2">
            <button disabled={busy} onClick={() => run(() => snoozeTask(t.id, istToIso(chipTime('2h'))))} className={button('ghost', 'sm')}>+2 hours</button>
            <button disabled={busy} onClick={() => run(() => snoozeTask(t.id, istToIso(chipTime('tom11'))))} className={button('ghost', 'sm')}>Tomorrow</button>
          </div>}
          {!mine && boss && <button disabled={busy} onClick={() => { if (confirm('Cancel this task?')) run(() => setTaskStatus(t.id, 'cancelled', 'Cancelled'), true) }} className={button('ghost', 'sm') + ' w-full'}>Cancel task</button>}
        </div>
      ) : live && t.status === 'completed' && (mine || boss) ? (
        <button disabled={busy} onClick={() => run(() => undoTask(t.id))} className={button('secondary', 'sm') + ' mb-4'}><Undo2 size={16} /> Undo: not done</button>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-2">
        <button onClick={() => { onClose(); brain({ task: t.id, label: t.title }) }} className={button('secondary', 'sm')}><Sparkles size={18} className="text-blue-text" /> Ask Brain about this task</button>
        {canDelete && <button onClick={() => setDel(true)} className={button('ghost', 'sm') + ' text-bad'}><Trash2 size={16} /> Delete</button>}
      </div>
      {t.parent_id && <button onClick={() => { setD(null); setView(t.parent_id!) }} className="mb-3 text-sm font-semibold text-blue-text">← Main task</button>}
      {d.subtasks.length > 0 && <section aria-label="Subtasks" className="mb-4"><h3 className="mb-1.5 text-sm font-semibold">Subtasks <span className="font-normal text-muted">{d.subtasks.filter((s) => s.status === 'completed').length}/{d.subtasks.length} done</span></h3>
        <ul className="divide-y divide-line rounded-xl border border-line">{d.subtasks.map((s) => <li key={s.id} className="flex min-h-12 items-center gap-2.5 px-3"><input type="checkbox" aria-label={`Done: ${s.title}`} checked={s.status === 'completed'} disabled={busy || !(mine || boss) || !['not_required', 'approved'].includes(s.approval_status)} onChange={(e) => run(() => setTaskStatus(s.id, e.target.checked ? 'completed' : 'todo'))} className="size-5 shrink-0" /><button onClick={() => { setD(null); setView(s.id) }} className={`min-w-0 flex-1 break-words py-2 text-left text-sm ${s.status === 'completed' ? 'text-muted line-through' : 'font-medium'}`}>{s.title}</button>{s.approval_status === 'pending' && <span className="text-xs text-muted">In review</span>}</li>)}</ul></section>}
      {del && <DeleteSheet kind="task" ids={[t.id]} what={t.title} onClose={() => setDel(false)} onDone={() => { setDel(false); onClose(); router.refresh() }} />}

      <BrainLink task={t} brain={d.brain} canEdit={live && (mine || boss)} onSaved={load} />
      {boss && live && (
        <div className="mb-4 grid grid-cols-2 gap-2">
          <label className="text-sm"><span className="mb-1 block font-medium">Department</span>
            <select defaultValue={t.department_id ?? ''} onChange={(e) => run(() => setTaskMeta(t.id, { department_id: e.target.value }))} className={inputClass + ' h-11 text-sm'}><option value="">None</option>{depts.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}</select></label>
          {(t.assigner_id === me.id || me.role === 'admin') && (t.department_id === 'finance' || t.department_id === 'hr') && (
            <label className="flex min-h-11 items-end gap-2 pb-2.5 text-sm font-medium"><input type="checkbox" defaultChecked={t.is_private} onChange={(e) => run(() => setTaskMeta(t.id, { is_private: e.target.checked }))} className="size-5" /> Private</label>)}
        </div>
      )}

      <section aria-label="Comments" className="border-t border-line pt-4">
        <h3 className="mb-2 font-semibold">Comments {d.comments.length > 0 && <span className="text-sm font-normal text-muted">{d.comments.length}</span>}</h3>
        <ul className="mb-3 space-y-3">{d.comments.map((c) => (
          <li key={c.id} className="flex gap-2.5"><Avatar name={c.author_name} size={30} />
            <div className="min-w-0 flex-1 rounded-xl bg-tint/50 px-3 py-2">
              <p className="text-xs text-muted"><b className="text-ink">{c.author_name}</b> · {shortWhen(c.created_at)}</p>
              {c.body && <p className="whitespace-pre-line break-words text-sm">{c.body}</p>}
              {c.link_url && <a href={c.link_url} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-1.5 break-all text-sm font-medium text-blue-text underline"><Link2 size={14} className="shrink-0" />{c.link_url}</a>}
              {c.file_path && (c.file_url ? (c.file_type?.startsWith('image/') ? <a href={c.file_url} target="_blank" rel="noreferrer"><img src={c.file_url} alt={c.file_name ?? 'Attached photo'} className="mt-1.5 max-h-48 rounded-lg border border-line" /></a>
                : <a href={c.file_url} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-1.5 text-sm font-medium text-blue-text underline"><FileText size={14} />{c.file_name}</a>) : <p className="mt-1 text-sm text-muted">File: {c.file_name}</p>)}
            </div></li>))}
          {!d.comments.length && <li className="text-sm text-muted">No comments yet. Ask a question, share a link or a photo.</li>}
        </ul>
        {live && <Composer taskId={t.id} people={people.filter((p) => p.id !== me.id)} onSent={load} />}
      </section>
    </Sheet>
  )
}

function BrainLink({ task, brain, canEdit, onSaved }: { task: Full; brain: { id: string; title: string } | null; canEdit: boolean; onSaved: () => void }) {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<BrainHit[]>([]); const [open, setOpen] = useState(false); const toast = useToast(); const [busy, go] = useTransition()
  useEffect(() => { if (!open) return; const t = setTimeout(() => searchBrain(q).then(setHits), 200); return () => clearTimeout(t) }, [q, open])
  const set = (id: string) => go(async () => { const r = await setTaskMeta(task.id, { brain_page_id: id }); toast(r); if (r?.ok) { setOpen(false); onSaved() } })
  return (
    <div className="mb-4">
      {brain ? <div className="flex items-center gap-2 rounded-xl border border-line p-3"><BookOpen size={18} className="text-blue-text" /><Link href={`/brain/${brain.id}`} className="min-w-0 flex-1 truncate text-sm font-semibold text-blue-text underline-offset-2 hover:underline">{brain.title}</Link>
        {canEdit && <button disabled={busy} onClick={() => set('')} aria-label="Remove Brain page" className="flex size-10 items-center justify-center rounded-lg text-muted hover:bg-tint"><X size={16} /></button>}</div>
        : canEdit && !open && <button onClick={() => setOpen(true)} className={button('ghost', 'sm')}><BookOpen size={18} /> Link a Brain page (SOP)</button>}
      {open && <div className="rounded-xl border border-line p-2">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Brain" aria-label="Search Brain pages" className={inputClass + ' h-11'} />
        <ul className="mt-1 max-h-48 overflow-y-auto">{hits.map((h) => <li key={h.id}><button disabled={busy} onClick={() => set(h.id)} className="flex min-h-11 w-full items-center rounded-lg px-2 text-left text-sm hover:bg-tint">{h.title}</button></li>)}
          {!hits.length && <li className="px-2 py-3 text-sm text-muted">No pages found.</li>}</ul>
        <button onClick={() => setOpen(false)} className={button('ghost', 'sm')}>Close</button>
      </div>}
    </div>
  )
}

function Composer({ taskId, people, onSent }: { taskId: string; people: Person[]; onSent: () => void }) {
  const [body, setBody] = useState(''); const [link, setLink] = useState(''); const [mentions, setMentions] = useState<Person[]>([]); const [file, setFile] = useState<File | null>(null)
  const [pick, setPick] = useState(false); const [showLink, setShowLink] = useState(false); const [busy, go] = useTransition(); const toast = useToast(); const ref = useRef<HTMLInputElement>(null)
  const send = () => go(async () => {
    let up: { path: string; name: string; type: string } | null = null
    if (file) {
      if (file.size > 10 * 1024 * 1024) { toast({ ok: false, message: 'Files can be up to 10 MB. Share bigger files as a Drive link.' }); return }
      const path = `task/${taskId}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '_').slice(-80)}`
      const { error } = await browserDb().storage.from('attachments').upload(path, file, { contentType: file.type || 'application/octet-stream' })
      if (error) { toast({ ok: false, message: 'Could not upload the file. Share it as a Drive link instead.' }); return }
      up = { path, name: file.name, type: file.type }
    }
    const r = await addComment(taskId, body, mentions.map((m) => m.id), link.trim(), up)
    toast(r); if (r?.ok) { setBody(''); setLink(''); setMentions([]); setFile(null); setShowLink(false); onSent() }
  })
  return (
    <div className="rounded-xl border border-line p-2">
      {mentions.length > 0 && <div className="mb-1 flex flex-wrap gap-1">{mentions.map((m) => <span key={m.id} className="inline-flex items-center gap-1 rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-blue-text">@{m.full_name}<button onClick={() => setMentions(mentions.filter((x) => x.id !== m.id))} aria-label={`Remove ${m.full_name}`}><X size={12} /></button></span>)}</div>}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="Write a comment…" aria-label="Comment" className="w-full resize-none bg-transparent px-1.5 py-1 text-base outline-none" />
      {showLink && <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://… (Drive, Canva, doc)" aria-label="Link" inputMode="url" className={inputClass + ' mb-1 h-11 text-sm'} />}
      {file && <p className="mb-1 flex items-center gap-2 text-sm"><Paperclip size={14} /> <span className="truncate">{file.name}</span><button onClick={() => setFile(null)} aria-label="Remove file" className="text-muted"><X size={14} /></button></p>}
      {pick && <ul className="mb-1 max-h-40 overflow-y-auto rounded-lg border border-line">{people.filter((p) => !mentions.some((m) => m.id === p.id)).map((p) => <li key={p.id}><button onClick={() => { setMentions([...mentions, p]); setPick(false) }} className="flex min-h-11 w-full items-center px-3 text-left text-sm hover:bg-tint">{p.full_name}</button></li>)}</ul>}
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setPick(!pick)} aria-label="Mention a teammate" title="Mention" className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-tint"><AtSign size={19} /></button>
        <button type="button" onClick={() => setShowLink(!showLink)} aria-label="Add a link" title="Link" className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-tint"><Link2 size={19} /></button>
        <button type="button" onClick={() => ref.current?.click()} aria-label="Attach a file or photo" title="File or photo" className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-tint"><Paperclip size={19} /></button>
        <input ref={ref} type="file" hidden accept="image/*,application/pdf,.docx,.xlsx,.pptx,.txt,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button disabled={busy || (!body.trim() && !link.trim() && !file)} onClick={send} className={button('primary', 'sm') + ' ml-auto'}>{busy ? <LoaderCircle size={18} className="animate-spin" /> : <Send size={18} />} Send</button>
      </div>
    </div>
  )
}

export function BoardSummary({ t, onClose }: { t: { title: string; assignee_name: string; status: string; due_at: string | null; progress_percent: number }; onClose: () => void }) {
  return (
    <Sheet title={t.title} onClose={onClose}>
      <p className="text-sm">For <b>{t.assignee_name}</b> · {t.status.replace('_', ' ')}{t.due_at ? ` · due ${shortWhen(t.due_at)}` : ''} · {t.progress_percent}% done</p>
      <p className="mt-3 flex items-start gap-2 rounded-lg bg-tint p-3 text-sm"><Check size={16} className="mt-0.5 shrink-0" /> You can see the title and status of everyone’s work. Details and comments are for the person, the one who gave it, their managers and Admin.</p>
    </Sheet>
  )
}
