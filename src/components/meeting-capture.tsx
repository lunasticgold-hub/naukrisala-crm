'use client'

import { Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { cancelRecording, finishRecording, meetingLive, retryNotes, startRecording } from '@/lib/free-actions'
import { saveNotes } from '@/lib/meeting-actions'
import { parseCaptions, parseTranscript } from '@/lib/meetings'
import { Sheet, useToast } from './client'
import { button } from './ui'

const Bar = ({ pct }: { pct: number }) => <div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-blue transition-all" style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} /></div>

/** Only written words can be added. The CRM keeps no sound. */
export function UploadSheet({ meeting, onClose }: { meeting: string; onClose: () => void }) {
  const router = useRouter(); const [err, setErr] = useState(''); const [msg, setMsg] = useState('')
  const transcript = async (f: File) => {
    setErr(''); setMsg('')
    if (f.size > 5 * 1024 ** 2) return setErr('This file is too large for a transcript. Choose the text file, not a recording.')
    const raw = await f.text()
    const segs = /\.(vtt|srt|sbv)$/i.test(f.name) || /-->/.test(raw) ? parseCaptions(raw) : parseTranscript(raw)
    if (!segs.length) return setErr('No lines found in this file. Use .vtt, .srt or a text file with “Name: words” lines.')
    const s = await saveNotes(meeting, { transcript: segs })
    if (!s?.ok) return setErr(s?.message ?? 'Could not save')
    const r = await startRecording(meeting, 'transcript', f.name)
    setMsg(r?.ok ? `${segs.length} lines saved. Notes and proposed tasks will appear in a few minutes.` : `${segs.length} lines saved. ${r?.message ?? ''}`)
    router.refresh()
  }
  return (
    <Sheet title="Add a transcript" onClose={onClose}>
      <p className="mb-4 text-sm text-muted">For a meeting the note taker was not in. Groq, a free online AI service, turns the text into notes and proposed tasks. The CRM does not take recordings.</p>
      <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line p-3 hover:border-blue"><Upload size={22} className="shrink-0" aria-hidden /><span><span className="block font-semibold">Transcript file (.vtt, .srt, .txt)</span><span className="block text-sm text-muted">Text only.</span></span>
        <input type="file" accept=".vtt,.srt,.sbv,.txt,text/plain,text/vtt" className="sr-only" onChange={(e) => e.target.files?.[0] && transcript(e.target.files[0])} /></label>
      {msg && <p className="mt-3 rounded-lg bg-ok-bg p-3 text-sm font-medium text-ok">{msg}</p>}
      {err && <p role="alert" className="mt-3 text-sm font-medium text-bad">{err}</p>}
    </Sheet>
  )
}

type Job = { id: string; status: string; stage: string | null; progress: number; error: string | null; created_at: string; duration_s: number | null; partial: boolean; source: string; parts_n: number; part_at: string | null; next_run_at: string | null }
const clock = (t: string) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
export function JobStatus({ meeting, initial, canRecord }: { meeting: string; initial: Job[]; canRecord: boolean }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [jobs, setJobs] = useState(initial); const [t0, setT0] = useState(0)
  useEffect(() => setJobs(initial), [initial])
  const active = jobs.find((j) => ['waiting_upload', 'queued', 'processing'].includes(j.status))
  useEffect(() => { setT0(Date.now()); if (!active) return; const t = setInterval(async () => { setT0(Date.now()); const l = await meetingLive(meeting).catch(() => null); if (l) { setJobs(l.jobs as Job[]); if (!l.jobs.some((j) => ['waiting_upload', 'queued', 'processing'].includes(j.status))) router.refresh() } }, 8000); return () => clearInterval(t) }, [active?.id, active?.status, meeting, router]) // eslint-disable-line react-hooks/exhaustive-deps
  const last = jobs[0]
  const run = (f: () => Promise<{ ok: boolean; message: string } | null>) => go(async () => { toast(await f()); const l = await meetingLive(meeting).catch(() => null); if (l) setJobs(l.jobs as Job[]); router.refresh() })
  if (!active && last?.status === 'failed' && last.error !== 'Recording thrown away.') return (
    <div className="mb-4 rounded-lg bg-bad-bg p-3 text-sm text-bad"><p><b>Notes could not be made.</b> {last.error}</p>
      {canRecord && (last.parts_n > 0 || last.source === 'transcript') && <button disabled={busy} onClick={() => run(() => retryNotes(last.id))} className={button('secondary', 'sm') + ' mt-2'}>Try again</button>}</div>)
  if (!active) return null
  if (active.status === 'waiting_upload') {
    // A part is saved every 10 minutes. Nothing for longer means the browser was closed.
    const quiet = t0 > 0 && t0 - new Date(active.part_at ?? active.created_at).getTime() > 780_000
    return (
      <div className="card mb-4 p-4">
        <p className="font-semibold">{quiet ? 'This recording was not finished' : 'Recording in progress'}</p>
        <p className="text-sm text-muted">{quiet ? (active.parts_n ? `The first ${Math.round((active.duration_s ?? 0) / 60)} minutes are saved.` : 'Nothing was saved from it.') : active.parts_n ? `${Math.round((active.duration_s ?? 0) / 60)} minutes saved so far.` : 'The sound is saved every 10 minutes.'}</p>
        {quiet && canRecord && <div className="mt-2 flex gap-2">{active.parts_n > 0 && <button disabled={busy} onClick={() => run(() => finishRecording(active.id, null, true))} className={button('primary', 'sm')}>Make notes from it</button>}
          <button disabled={busy} onClick={() => run(() => cancelRecording(active.id))} className={button('secondary', 'sm')}>Throw away</button></div>}
      </div>)
  }
  const waiting = active.next_run_at && t0 > 0 && new Date(active.next_run_at).getTime() > t0 + 20_000
  return (
    <div className="card mb-4 p-4">
      <p className="font-semibold">{active.stage ?? 'Working'}{active.partial && ' (part of the meeting)'}</p>
      <p className="text-sm text-muted">{waiting ? `Continues by itself at about ${clock(active.next_run_at!)}.` : active.error?.startsWith('The AI key') ? active.error : 'Usually a few minutes. You can leave this page; you get a notification when the notes are ready.'}</p>
      <div className="mt-2"><Bar pct={active.progress} /></div>
    </div>
  )
}
