'use client'

import { BookOpen, Check, ChevronLeft, Download, Mail, Mic, Pencil, Play, Plus, Printer, Search, Trash2, Upload, UserPlus } from 'lucide-react'
import { meetingToBrain } from '@/lib/workspace-actions'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { reviewTasks } from '@/lib/lead-actions'
import { isLive, shortWhen, type Task } from '@/lib/leads'
import { addNoteTaker, deleteMeeting, logEmail, saveNotes } from '@/lib/meeting-actions'
import { BOT, PLATFORM, parseTranscript, stamp, type Attendee, type Meeting, type NoteTaker, type Notes, type Seg } from '@/lib/meetings'
import { Sheet, useToast } from './client'
import { AddTask } from './lead-forms'
import { BotChip, NotConnected, RemoveSheet } from './meeting-bits'
import { JobStatus, RecordSheet, UploadSheet } from './meeting-capture'
import { playUrls, sendNotesGmail } from '@/lib/free-actions'
import { TaskState } from './tasks-view'
import { Avatar, button, Empty, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string }
type Me = { id: string; role: string; name: string; email: string }
type Email = { id: number; sent_by_name: string | null; subject: string; recipients: string[]; content: Record<string, unknown>; method: string; status: string; error: string | null; created_at: string }
const TABS = ['Summary', 'Tasks', 'Transcript', 'Recording'] as const

export function MeetingPage({ m, attendees, notes, tasks, emails, settings, people, lead, me, site, jobs, google, aiReady }: { m: Meeting; attendees: Attendee[]; notes: Notes | null; tasks: Task[]; emails: Email[]; settings: NoteTaker; people: Person[]; lead: { id: string; full_name: string } | null; me: Me; site: string; jobs: Parameters<typeof JobStatus>[0]['initial']; google: boolean; aiReady: boolean }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [tab, setTab] = useState<(typeof TABS)[number]>('Summary'); const [sheet, setSheet] = useState<'' | 'remove' | 'send' | 'edit' | 'task' | 'record' | 'upload'>(''); const [audio, setAudio] = useState<string[]>([]); const [playing, setPlaying] = useState(0)
  const admin = me.role === 'admin'; const organiser = m.organiser_id === me.id
  const canEdit = admin || (me.role === 'manager' && organiser)
  const canRemove = admin || (me.role === 'manager' && organiser && settings.manager_remove)
  const canSend = admin || (me.role === 'manager' && organiser && settings.manager_send)
  const canRecord = admin || organiser || canEdit
  const live = Boolean(BOT[m.bot_status]?.live)
  const upcoming = live || (m.starts_at && new Date(m.starts_at).getTime() > Date.now() - 3 * 3600e3)
  const n = notes ?? { meeting_id: m.id, summary: null, decisions: [], discussion: [], open_questions: [], transcript: [], versions: [], edited_at: null }
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const adminName = people.find((p) => p.role === 'admin')?.full_name.split(' ')[0]
  const ready = Boolean(n.summary || n.transcript.length || n.decisions.length)
  const md = useMemo(() => toMarkdown(m, n, tasks, name, attendees), [m, n, tasks, name, attendees])
  const run = (fn: () => Promise<{ ok: boolean; message: string } | null>) => go(async () => { const r = await fn(); toast(r); router.refresh() })

  return (
    <div className="pb-28 sm:pb-6">
      <Link href="/meetings" className="-ml-2 mb-1 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text print:hidden"><ChevronLeft size={18} /> Meetings</Link>
      <header className="mb-4">
        <div className="flex flex-wrap items-start gap-2"><h1 className="mr-auto break-words text-[22px] font-bold tracking-tight sm:text-2xl">{m.title}</h1><BotChip m={m} /></div>
        <p className="mt-1 text-sm text-muted">{m.starts_at && shortWhen(m.starts_at)} · {PLATFORM[m.platform]}{m.ends_at && m.starts_at && ` · ${Math.round((+new Date(m.ends_at) - +new Date(m.starts_at)) / 60000)} min`}{m.visibility === 'admin_only' && ' · Admin only'}
          {m.link && <> · <a href={m.link} target="_blank" rel="noreferrer" className="font-medium text-blue-text underline">Open meeting link</a></>}</p>
        {m.partial_at && <p className="mt-2 rounded-lg bg-warn-bg p-2 text-sm font-semibold text-warn">Partial — note taker removed at {new Date(m.partial_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}{m.discarded_at && '. Recording and notes were discarded.'}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">{attendees.map((a) => <span key={a.id} className="inline-flex items-center gap-1.5 rounded-full border border-line py-0.5 pl-0.5 pr-2.5 text-sm">{<Avatar name={a.display_name} size={24} />}{a.user_id && (me.role !== 'caller' || a.user_id === me.id) ? <Link href={`/team/${a.user_id}`} className="hover:underline">{a.display_name}</Link> : a.display_name}{a.is_external && <span className="text-xs text-muted">(guest)</span>}</span>)}
          {lead && <Link href={`/leads/${lead.id}`} className="rounded-full bg-tint px-2.5 py-1 text-sm font-semibold text-blue-text">Lead: {lead.full_name.replace('[Sample] ', '')}</Link>}</div>
      </header>
      {!aiReady && <NotConnected admin={admin} />}
      {['google_meet', 'zoom', 'teams', 'other'].includes(m.platform) && canRecord && <p className="mb-4 rounded-lg bg-tint p-3 text-sm">For {PLATFORM[m.platform]}, no bot joins the call. <b>Tap Record</b> when it starts (on a laptop you can record the meeting tab’s sound), or <b>upload</b> the recording or transcript after. Notes and tasks are created automatically.</p>}
      <JobStatus meeting={m.id} initial={jobs} canRecord={canRecord} />

      <div className="fixed inset-x-0 bottom-16 z-20 flex gap-2 overflow-x-auto border-t border-line bg-surface p-3 sm:static sm:mb-4 sm:flex-wrap sm:border-0 sm:bg-transparent sm:p-0 print:hidden">
        {canRemove && upcoming && (['will_join', 'joining', 'waiting_admit', 'recording'].includes(m.bot_status)
          ? <button onClick={() => setSheet('remove')} className={button(live ? 'danger' : 'secondary', 'sm') + ' shrink-0'}>Remove Note Taker</button>
          : ['removed', 'skipped'].includes(m.bot_status) && <button disabled={busy} onClick={() => run(() => addNoteTaker(m.id, 'this'))} className={button('secondary', 'sm') + ' shrink-0'}><UserPlus size={16} /> Add Note Taker</button>)}
        {canRecord && m.bot_status !== 'removed' && !settings.paused && <button onClick={() => setSheet('record')} className={button('danger', 'sm') + ' shrink-0'}><Mic size={16} /> Record</button>}
        {canRecord && <button onClick={() => setSheet('upload')} className={button('secondary', 'sm') + ' shrink-0'}><Upload size={16} /> Upload</button>}
        {canSend && ready && <button onClick={() => setSheet('send')} className={button('primary', 'sm') + ' shrink-0'}><Mail size={16} /> Send Notes by Email</button>}
        {canEdit && <button onClick={() => setSheet('edit')} className={button('secondary', 'sm') + ' shrink-0'}><Pencil size={16} /> {ready ? 'Edit notes' : 'Add notes'}</button>}
        <button onClick={() => setSheet('task')} className={button('secondary', 'sm') + ' shrink-0'}><Plus size={16} /> Action item</button>
        {ready && <button disabled={busy} onClick={() => go(async () => { const r = await meetingToBrain(m.id); toast(r); if (r?.ok) router.push(`/brain/${r.data}`) })} className={button('secondary', 'sm') + ' shrink-0'}><BookOpen size={16} /> Save to Brain</button>}
        {ready && <button onClick={() => download(`${m.title}.md`, md)} className={button('ghost', 'sm') + ' shrink-0'}><Download size={16} /> Markdown</button>}
        {ready && <button onClick={() => print()} className={button('ghost', 'sm') + ' shrink-0'}><Printer size={16} /> PDF</button>}
      </div>

      <div role="tablist" className="mb-4 grid grid-cols-4 gap-1 rounded-xl bg-line/50 p-1 lg:hidden print:hidden">
        {TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`h-10 rounded-lg text-sm font-semibold ${tab === t ? 'bg-surface shadow-card' : 'text-muted'}`}>{t}{t === 'Tasks' && tasks.length > 0 && ` ${tasks.length}`}</button>)}
      </div>
      <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
        <section className={`${tab === 'Summary' ? '' : 'max-lg:hidden'} print:block`}><SummaryBlock n={n} processing={m.status === 'processing'} /></section>
        <section className={`${tab === 'Tasks' ? '' : 'max-lg:hidden'} print:block`}>
          <h2 className="mb-2 text-lg font-semibold">Action items</h2>
          {!tasks.length ? <p className="card p-4 text-sm text-muted">No action items yet. Add one with its exact quote: it goes to {adminName ?? 'Admin'} for review.</p> : (
            <ul className="space-y-2">{tasks.map((t) => (
              <li key={t.id} className="card p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2"><p className="font-medium">{t.title}</p><TaskState t={t} /></div>
                <p className="mt-0.5 text-sm text-muted">{name[t.assignee_id] ?? '?'}{t.due_at ? ` · due ${shortWhen(t.due_at)}` : ' · deadline not stated: Admin to set'}</p>
                {t.needs_confirmation && <p className="text-xs font-semibold text-warn">Needs Admin confirmation</p>}
                {t.source_quote && <button onClick={() => setTab('Transcript')} className="mt-1 block text-left text-sm italic text-muted hover:underline">“{t.source_quote}”{t.source_ts != null && ` · ${stamp(t.source_ts)}`}</button>}
                {admin && t.approval_status === 'pending' && <button disabled={busy} onClick={() => run(() => reviewTasks([t.id], 'approve'))} className={button('primary', 'sm') + ' mt-2 !bg-[#1F9D55] !text-white'}><Check size={16} /> Approve</button>}
              </li>))}</ul>
          )}
          {admin && tasks.filter((t) => t.approval_status === 'pending').length > 1 && <button disabled={busy} onClick={() => run(() => reviewTasks(tasks.filter((t) => t.approval_status === 'pending').map((t) => t.id), 'approve'))} className={button('primary', 'sm') + ' mt-3'}>Approve all from this meeting</button>}
        </section>
        <section className={`${tab === 'Transcript' ? '' : 'max-lg:hidden'} lg:col-span-2`}><Transcript m={m} segs={n.transcript} canEdit={canEdit} /></section>
        <section className={`${tab === 'Recording' ? '' : 'max-lg:hidden'} lg:col-span-2 print:hidden`}>
          <h2 className="mb-2 text-lg font-semibold">Recording</h2>
          {m.recording_url ? (audio.length ? <div>
              <audio key={playing} controls autoPlay src={audio[playing]} onEnded={() => setPlaying((i) => (i + 1 < audio.length ? i + 1 : i))} className="w-full" />
              {audio.length > 1 && <div className="mt-2 flex flex-wrap gap-1.5">{audio.map((_, i) => <button key={i} onClick={() => setPlaying(i)} aria-pressed={playing === i} className={`min-h-10 rounded-lg border px-3 text-sm ${playing === i ? 'border-blue bg-tint font-semibold' : 'border-line'}`}>{stamp(i * 600)}</button>)}</div>}</div>
            : <button disabled={busy} onClick={() => go(async () => { const u = await playUrls(m.id); if (u.length) { setPlaying(0); setAudio(u) } else toast({ ok: false, message: 'The recording is not available any more.' }) })} className={button('secondary', 'sm')}><Play size={16} /> Play recording</button>)
            : <p className="card p-4 text-sm text-muted">{m.discarded_at ? 'The recording was deleted. Only a note in the deletion log remains.' : 'No recording stored for this meeting.'}</p>}
          <p className="mt-2 text-xs text-muted">Recordings are deleted automatically after {settings.retention_days ?? 180} days, or sooner (oldest first) if the free storage fills up.</p>
          {admin && m.recording_url && <button disabled={busy} onClick={() => { if (confirm('Delete the recording? Notes and transcript stay.')) run(() => deleteMeeting(m.id, 'recording')) }} className={button('ghost', 'sm') + ' mt-2 text-bad'}><Trash2 size={16} /> Delete recording</button>}
        </section>
      </div>
      {emails.length > 0 && (
        <section className="mt-6 print:hidden"><h2 className="mb-2 text-lg font-semibold">Send log</h2>
          <ul className="card divide-y divide-line">{emails.map((e) => <li key={e.id} className="p-3 text-sm"><b>{e.sent_by_name}</b> {e.method === 'mail_app' ? 'opened an email in their mail app' : e.status === 'sent' ? 'sent' : 'tried to send'} to {e.recipients.join(', ')} · {shortWhen(e.created_at)}
            <span className="block text-xs text-muted">{Object.entries(e.content).filter(([, v]) => v === true || typeof v === 'string').map(([k, v]) => (v === true ? k : `${k}: ${v}`)).join(' · ')}{e.error && ` · Error: ${e.error}`}</span></li>)}</ul>
        </section>
      )}
      {admin && <button onClick={() => { if (confirm('Delete this meeting, its notes and transcript? Approved tasks stay.')) go(async () => { const r = await deleteMeeting(m.id, 'all'); toast(r); if (r?.ok) router.push('/meetings') }) }} className={button('ghost', 'sm') + ' mt-6 text-bad print:hidden'}><Trash2 size={16} /> Delete meeting</button>}

      {sheet === 'remove' && <RemoveSheet m={m} admin={admin} onClose={() => setSheet('')} />}
      {sheet === 'edit' && <EditNotes m={m} n={n} onClose={() => setSheet('')} />}
      {sheet === 'task' && <AddTask people={people} meetingId={m.id} meId={me.id} meRole={me.role} adminName={adminName} onClose={() => setSheet('')} />}
      {sheet === 'send' && <SendNotes m={m} n={n} tasks={tasks} attendees={attendees} people={people} settings={settings} me={me} site={site} google={google} onClose={() => setSheet('')} />}
      {sheet === 'record' && <RecordSheet meeting={m.id} onClose={() => setSheet('')} />}
      {sheet === 'upload' && <UploadSheet meeting={m.id} onClose={() => setSheet('')} />}
    </div>
  )
}

function SummaryBlock({ n, processing }: { n: Notes; processing: boolean }) {
  if (processing && !n.summary) return <div className="card p-5"><p className="font-semibold">Making the notes…</p><div className="mt-3 h-2 overflow-hidden rounded-full bg-line"><div className="h-full w-1/3 animate-pulse rounded-full bg-blue" /></div></div>
  if (!n.summary && !n.decisions.length && !n.discussion.length) return <Empty icon={<Pencil size={24} />} title="No notes yet" text="Notes appear here after the meeting. You can also add them by hand." />
  const list = (title: string, xs: string[]) => xs.length > 0 && <div className="mt-4"><h3 className="mb-1 font-semibold">{title}</h3><ul className="list-disc space-y-1 pl-5">{xs.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
  return (
    <div className="card p-5">
      <h2 className="text-lg font-semibold">Summary</h2>
      {n.summary && <p className="mt-1 whitespace-pre-line">{n.summary}</p>}
      {list('Decisions', n.decisions)}{list('Discussion notes', n.discussion)}{list('Open questions / blockers', n.open_questions)}
      {n.edited_at && <p className="mt-4 text-xs text-muted">Edited {shortWhen(n.edited_at)} · {n.versions.length} earlier version{n.versions.length === 1 ? '' : 's'} kept</p>}
    </div>
  )
}

function Transcript({ m, segs, canEdit }: { m: Meeting; segs: Seg[]; canEdit: boolean }) {
  const [q, setQ] = useState(''); const [ren, setRen] = useState<string | null>(null); const [to, setTo] = useState(''); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  const speakers = [...new Set(segs.map((s) => s.speaker))]
  const shown = q ? segs.filter((s) => s.text.toLowerCase().includes(q.toLowerCase()) || s.speaker.toLowerCase().includes(q.toLowerCase())) : segs
  return (
    <>
      <h2 className="mb-2 text-lg font-semibold">Transcript</h2>
      {!segs.length ? <p className="card p-4 text-sm text-muted">No transcript yet.{canEdit && ' Use Add notes to paste one (from Google Meet, Zoom or any recorder).'}</p> : <>
        <label className="relative mb-2 block"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the transcript" aria-label="Search the transcript" className={inputClass + ' pl-10'} /></label>
        {speakers.length === 1 && speakers[0] === 'Speaker' ? <p className="mb-3 text-sm text-muted">Written by free speech recognition: it can mishear words, and it does not show who spoke.</p> : canEdit && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Rename speaker:</span>{speakers.map((s) => <button key={s} onClick={() => { setRen(s); setTo(s) }} className="min-h-9 rounded-full border border-line px-3">{s}</button>)}</div>}
        <ol className="card divide-y divide-line">{shown.map((s, i) => (
          <li key={i} className="flex gap-3 p-3"><span className="w-12 shrink-0 pt-0.5 text-xs tabular-nums text-muted">{stamp(s.start)}</span>
            <p className="min-w-0 break-words">{s.speaker !== 'Speaker' && <b>{s.speaker}</b>}{s.edited && <span className="ml-1 text-xs text-muted">(edited)</span>}{(s.speaker !== 'Speaker' || s.edited) && <br />}{s.confidence != null && s.confidence < 0.6 ? <span className="underline decoration-amber-500 decoration-dotted underline-offset-4" title="Low confidence">{s.text}</span> : s.text}</p></li>))}</ol>
      </>}
      {ren && <Sheet title={`Rename “${ren}”`} onClose={() => setRen(null)}>
        <p className="mb-2 text-sm text-muted">Fixes the name on every line of this transcript.</p>
        <input value={to} onChange={(e) => setTo(e.target.value)} data-focus aria-label="New name" className={inputClass + ' mb-4'} />
        <button disabled={busy || !to.trim()} onClick={() => go(async () => { const r = await saveNotes(m.id, { transcript: segs.map((s) => (s.speaker === ren ? { ...s, speaker: to.trim() } : s)) }); toast(r); setRen(null); router.refresh() })} className={button() + ' w-full'}>Rename everywhere</button>
      </Sheet>}
    </>
  )
}

function EditNotes({ m, n, onClose }: { m: Meeting; n: Notes; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const lines = (s: FormDataEntryValue | null) => String(s ?? '').split('\n').map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean)
  return (
    <Sheet title="Meeting notes" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget); const raw = String(f.get('transcript') ?? '').trim()
        const p: Record<string, unknown> = { summary: f.get('summary'), decisions: lines(f.get('decisions')), discussion: lines(f.get('discussion')), open_questions: lines(f.get('open')) }
        if (raw) p.transcript = parseTranscript(raw)
        go(async () => { const r = await saveNotes(m.id, p); toast(r); if (r?.ok) { onClose(); router.refresh() } })
      }}>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="en-s">Summary (5–8 lines)</label><textarea id="en-s" name="summary" rows={5} defaultValue={n.summary ?? ''} className={inputClass + ' h-auto py-2'} /></div>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="en-d">Decisions (one per line, with who decided)</label><textarea id="en-d" name="decisions" rows={3} defaultValue={n.decisions.join('\n')} className={inputClass + ' h-auto py-2'} /></div>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="en-c">Discussion notes (one per line)</label><textarea id="en-c" name="discussion" rows={3} defaultValue={n.discussion.join('\n')} className={inputClass + ' h-auto py-2'} /></div>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="en-o">Open questions / blockers</label><textarea id="en-o" name="open" rows={2} defaultValue={n.open_questions.join('\n')} className={inputClass + ' h-auto py-2'} /></div>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="en-t">Paste transcript {n.transcript.length > 0 && '(replaces the current one)'}</label>
          <textarea id="en-t" name="transcript" rows={4} placeholder={'[00:12] Abhigyan: Batch 9 starts 14 January\n[00:20] Riya: I will call the list by Friday'} className={inputClass + ' h-auto py-2 font-mono text-xs'} /></div>
        <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Saving…' : 'Save notes'}</button>
      </form>
    </Sheet>
  )
}

type SendOpts = { summary: boolean; decisions: boolean; tasks: 'own' | 'everyone' | 'none'; discussion: boolean; transcript: boolean; link: boolean; proposed: 'omit' | 'label' }
function buildEmail(m: Meeting, n: Notes, tasks: Task[], name: Record<string, string>, o: SendOpts, who: { user_id: string | null; display_name: string } | null, site: string) {
  const out: string[] = [`Hi ${who?.display_name.split(' ')[0] ?? 'team'},`, '', `Notes from "${m.title}"${m.starts_at ? ` on ${shortWhen(m.starts_at)}` : ''}.`, '']
  if (o.summary && n.summary) out.push('SUMMARY', n.summary, '')
  if (o.decisions && n.decisions.length) out.push('DECISIONS', ...n.decisions.map((d) => `• ${d}`), '')
  const pick = tasks.filter((t) => (isLive(t) || (o.proposed === 'label' && t.approval_status === 'pending')) && t.status !== 'cancelled' && (o.tasks === 'everyone' || (o.tasks === 'own' && t.assignee_id === who?.user_id)))
  if (o.tasks !== 'none' && pick.length) out.push(o.tasks === 'own' ? 'YOUR TASKS' : 'ACTION ITEMS', ...pick.map((t) => `• ${t.title}${o.tasks === 'everyone' ? ` (${name[t.assignee_id] ?? '?'})` : ''}${t.due_at ? ` — due ${shortWhen(t.due_at)}` : ''}${isLive(t) ? '' : ' — Proposed, pending confirmation'}`), '')
  if (o.discussion && n.discussion.length) out.push('DISCUSSION', ...n.discussion.map((d) => `• ${d}`), '')
  if (o.transcript && n.transcript.length) out.push('TRANSCRIPT', ...n.transcript.map((s) => `[${stamp(s.start)}] ${s.speaker}: ${s.text}`), '')
  if (o.link) out.push(`Open in CRM: ${site}/meetings/${m.id}`, '')
  out.push('— NaukriSala Notes')
  return out.join('\n')
}

function SendNotes({ m, n, tasks, attendees, people, settings, me, site, google, onClose }: { m: Meeting; n: Notes; tasks: Task[]; attendees: Attendee[]; people: Person[]; settings: NoteTaker; me: Me; site: string; google: boolean; onClose: () => void }) {
  const toast = useToast(); const router = useRouter(); const [busy, go] = useTransition()
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const real = (e: string | null) => Boolean(e && !e.endsWith('@login.naukrisala-crm.in'))
  const [extra, setExtra] = useState<{ user_id: null; display_name: string; email: string; is_external: true }[]>([]); const [add, setAdd] = useState('')
  const all = [...attendees.filter((a) => real(a.email) && a.email !== me.email), ...extra]
  const noMail = attendees.filter((a) => !real(a.email))
  const [to, setTo] = useState<string[]>(all.map((a) => a.email!))
  const [o, setO] = useState<SendOpts>({ summary: true, decisions: true, tasks: 'own', discussion: false, transcript: false, link: true, proposed: settings.proposed_in_email ?? 'omit' })
  const [subject, setSubject] = useState(`Meeting notes: ${m.title} — ${m.starts_at ? new Date(m.starts_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : ''}`)
  const [peek, setPeek] = useState(0)
  const chosen = all.filter((a) => to.includes(a.email!))
  const preview = buildEmail(m, n, tasks, name, o, chosen[peek] ?? null, site)
  const content = { summary: o.summary, decisions: o.decisions, tasks: o.tasks, discussion: o.discussion, transcript: o.transcript, link: o.link, proposed: o.proposed }
  const open = (emails: string[], who: (typeof chosen)[number] | null) => {
    const body = buildEmail(m, n, tasks, name, o, who, site)
    location.href = `mailto:${emails.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.length > 1800 ? body.slice(0, 1750) + `\n…\nFull notes: ${site}/meetings/${m.id}` : body)}`
    go(async () => { await logEmail(m.id, subject, emails, content, 'mail_app', 'opened'); router.refresh() })
  }
  const tog = (k: keyof SendOpts, label: string) => <label className="flex min-h-11 items-center justify-between gap-2 text-sm font-medium">{label}<input type="checkbox" checked={Boolean(o[k])} onChange={(e) => setO({ ...o, [k]: e.target.checked })} className="size-5" /></label>
  return (
    <Sheet title="Send notes by email" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">Nothing is emailed until you tap a send button below.</p>
      <h3 className="mb-1 text-sm font-semibold">Recipients</h3>
      <ul className="mb-2 divide-y divide-line rounded-xl border border-line">{all.map((a) => <li key={a.email}><label className="flex min-h-12 items-center gap-3 px-3"><input type="checkbox" checked={to.includes(a.email!)} onChange={(e) => setTo(e.target.checked ? [...to, a.email!] : to.filter((x) => x !== a.email))} className="size-5" />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{a.display_name}{a.is_external && <span className="ml-1.5 rounded bg-warn-bg px-1.5 text-xs text-warn">External</span>}</span><span className="block truncate text-xs text-muted">{a.email}</span></span></label></li>)}</ul>
      {noMail.length > 0 && <p className="mb-2 text-xs text-muted">No email saved for: {noMail.map((a) => a.display_name).join(', ')}. Add their email in Team members, or type it below.</p>}
      <div className="mb-4 flex gap-2"><input value={add} onChange={(e) => setAdd(e.target.value)} inputMode="email" placeholder="Add another email" aria-label="Add another email" className={inputClass} />
        <button type="button" onClick={() => { const e = add.trim().toLowerCase(); if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !all.some((a) => a.email === e)) { setExtra([...extra, { user_id: null, display_name: e.split('@')[0], email: e, is_external: true }]); setTo([...to, e]); setAdd('') } }} className={button('secondary', 'sm')}>Add</button></div>
      <h3 className="mb-1 text-sm font-semibold">What to include</h3>
      <div className="mb-3 divide-y divide-line rounded-xl border border-line px-3">
        {tog('summary', 'Summary')}{tog('decisions', 'Decisions')}
        <label className="flex min-h-11 items-center justify-between gap-2 text-sm font-medium">Action items<select value={o.tasks} onChange={(e) => setO({ ...o, tasks: e.target.value as SendOpts['tasks'] })} className="h-9 rounded-lg border border-line bg-surface px-2"><option value="own">Only each person&apos;s own</option><option value="everyone">Everyone&apos;s tasks</option><option value="none">Leave out</option></select></label>
        <label className="flex min-h-11 items-center justify-between gap-2 text-sm font-medium">Unapproved tasks<select value={o.proposed} onChange={(e) => setO({ ...o, proposed: e.target.value as SendOpts['proposed'] })} className="h-9 rounded-lg border border-line bg-surface px-2"><option value="omit">Leave out</option><option value="label">Show as “Proposed”</option></select></label>
        {tog('discussion', 'Discussion notes')}{tog('transcript', 'Full transcript')}{tog('link', 'Link to the meeting in CRM')}
      </div>
      <label className="mb-1 block text-sm font-semibold" htmlFor="sn-s">Subject</label><input id="sn-s" value={subject} onChange={(e) => setSubject(e.target.value)} className={inputClass + ' mb-3'} />
      <div className="mb-1 flex items-center gap-2"><h3 className="mr-auto text-sm font-semibold">Preview</h3>{o.tasks === 'own' && chosen.length > 1 && <select value={peek} onChange={(e) => setPeek(Number(e.target.value))} aria-label="Preview for" className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">{chosen.map((a, i) => <option key={a.email} value={i}>As {a.display_name}</option>)}</select>}</div>
      <div className="mb-4 overflow-hidden rounded-xl border border-line"><div className="bg-blue px-4 py-3 font-semibold text-on-blue">NaukriSala · Meeting notes</div><pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words p-4 font-sans text-sm">{preview}</pre></div>
      {google && chosen.length > 0 && <button disabled={busy} onClick={() => go(async () => {
        const mails = o.tasks === 'own' ? chosen.map((a) => ({ to: a.email!, text: buildEmail(m, n, tasks, name, o, a, site) })) : chosen.map((a) => ({ to: a.email!, text: buildEmail(m, n, tasks, name, o, chosen.length === 1 ? a : null, site) }))
        const r = await sendNotesGmail(m.id, subject, mails, content); toast(r); if (r?.ok) onClose(); router.refresh()
      })} className={button() + ' mb-2 w-full'}><Mail size={18} /> {busy ? 'Sending…' : `Send from my Gmail (${chosen.length} ${chosen.length === 1 ? 'email' : 'emails'})`}</button>}
      <p className="mb-2 text-xs text-muted">{google ? 'Or open it in your mail app instead:' : 'Sent from your own mail app. To send straight from the CRM, connect Google in Settings → Note taker.'}</p>
      {!chosen.length ? <p className="text-sm font-medium text-bad">Tick at least one person.</p> : o.tasks === 'own' && chosen.length > 1 ? (
        <div className="space-y-2">{chosen.map((a) => <button key={a.email} disabled={busy} onClick={() => open([a.email!], a)} className={button('secondary') + ' w-full justify-between'}><span className="truncate">Email {a.display_name}</span><Mail size={18} /></button>)}</div>
      ) : <button disabled={busy} onClick={() => open(chosen.map((a) => a.email!), chosen.length === 1 ? chosen[0] : null)} className={button() + ' w-full'}><Mail size={18} /> Open email to {chosen.length} {chosen.length === 1 ? 'person' : 'people'}</button>}
      {busy && <span className="sr-only">Saving to send log</span>}
      <button onClick={() => { toast({ ok: true, message: 'Done.' }); onClose() }} className={button('ghost', 'sm') + ' mt-1 w-full'}>Close</button>
    </Sheet>
  )
}

function toMarkdown(m: Meeting, n: Notes, tasks: Task[], name: Record<string, string>, att: Attendee[]) {
  const o = [`# ${m.title}`, '', `${m.starts_at ? shortWhen(m.starts_at) : ''} · ${PLATFORM[m.platform]}`, `Attendees: ${att.map((a) => a.display_name).join(', ')}`, '']
  if (n.summary) o.push('## Summary', n.summary, '')
  if (n.decisions.length) o.push('## Decisions', ...n.decisions.map((d) => `- ${d}`), '')
  if (tasks.length) o.push('## Action items', ...tasks.map((t) => `- [${isLive(t) ? 'x' : ' '}] ${t.title} — ${name[t.assignee_id] ?? '?'}${t.due_at ? `, due ${shortWhen(t.due_at)}` : ''}${isLive(t) ? '' : ' (pending review)'}${t.source_quote ? `\n  > ${t.source_quote}` : ''}`), '')
  if (n.discussion.length) o.push('## Discussion', ...n.discussion.map((d) => `- ${d}`), '')
  if (n.open_questions.length) o.push('## Open questions', ...n.open_questions.map((d) => `- ${d}`), '')
  if (n.transcript.length) o.push('## Transcript', ...n.transcript.map((s) => `**${stamp(s.start)} ${s.speaker}:** ${s.text}`))
  return o.join('\n')
}
function download(file: string, text: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' })); a.download = file.replace(/[^\w .-]+/g, ''); a.click()
}
