'use client'

import { CircleStop, Download, Mic, MonitorUp, Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { cancelRecording, meetingLive, startRecording } from '@/lib/free-actions'
import { saveNotes } from '@/lib/meeting-actions'
import { parseCaptions, parseTranscript, stamp } from '@/lib/meetings'
import { Sheet, useToast } from './client'
import { button } from './ui'

type Ticket = { job: string; key: string; upload_url: string }
function upload(t: Ticket, body: Blob, partial: boolean, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('POST', `${t.upload_url}/upload/${t.job}?k=${t.key}${partial ? '&partial=1' : ''}`)
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100))
    x.onload = () => (x.status === 200 ? resolve() : reject(new Error(x.status === 410 ? 'The Admin discarded this recording.' : x.status === 413 ? 'File too large for the free server.' : `Upload failed (${x.status})`)))
    x.onerror = () => reject(new Error('Could not reach the free server. Check internet; your recording is kept on this device.'))
    x.send(body)
  })
}

export function RecordSheet({ meeting, onClose }: { meeting: string; onClose: () => void }) {
  const router = useRouter(); const toast = useToast()
  const [consent, setConsent] = useState(false); const [tab, setTab] = useState(false); const [state, setState] = useState<'ready' | 'rec' | 'uploading' | 'failed'>('ready')
  const [secs, setSecs] = useState(0); const [pct, setPct] = useState(0); const [err, setErr] = useState('')
  const rec = useRef<MediaRecorder | null>(null), chunks = useRef<Blob[]>([]), ticket = useRef<Ticket | null>(null), streams = useRef<MediaStream[]>([]), lock = useRef<{ release: () => Promise<void> } | null>(null), started = useRef(0)
  const stopAll = () => { streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop())); void lock.current?.release().catch(() => {}) }
  useEffect(() => () => stopAll(), [])
  useEffect(() => { if (state !== 'rec') return; const t = setInterval(() => setSecs(Math.round((Date.now() - started.current) / 1000)), 1000); return () => clearInterval(t) }, [state])
  // Admin removed the note taker: stop now; keep or throw away what was recorded, as he chose.
  const finishRef = useRef<(keep?: boolean, partial?: boolean) => Promise<void>>(async () => {})
  useEffect(() => {
    if (state !== 'rec') return
    const t = setInterval(async () => {
      const live = await meetingLive(meeting).catch(() => null)
      if (live?.meeting?.bot_status === 'removed') {
        clearInterval(t)
        const discard = Boolean(live.meeting.discarded_at)
        toast({ ok: false, message: discard ? 'The note taker was removed and the recording discarded.' : 'The note taker was removed. Saving what was recorded so far.' })
        void finishRef.current(!discard, true)
      }
    }, 4000)
    return () => clearInterval(t)
  }, [state, meeting, toast])
  const start = async () => {
    setErr('')
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      streams.current = [mic]
      let out: MediaStream = mic
      if (tab) {
        const scr = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        streams.current.push(scr)
        if (!scr.getAudioTracks().length) throw new Error('No meeting sound was shared. Choose the meeting tab and tick “Share tab audio”.')
        const ctx = new AudioContext(), dest = ctx.createMediaStreamDestination()
        ctx.createMediaStreamSource(mic).connect(dest); ctx.createMediaStreamSource(new MediaStream(scr.getAudioTracks())).connect(dest)
        out = dest.stream
      }
      const r = await startRecording(meeting, 'recorder')
      if (!r?.ok) { stopAll(); setErr(r?.message ?? 'Could not start'); return }
      ticket.current = r.data as Ticket
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''
      const m = new MediaRecorder(out, { mimeType: mime || undefined, audioBitsPerSecond: 32000 })
      m.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
      m.start(10_000); rec.current = m; started.current = Date.now(); setState('rec')
      lock.current = await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').catch(() => null) ?? null
    } catch (e) { stopAll(); setErr((e as Error).message.includes('Permission') || (e as Error).name === 'NotAllowedError' ? 'Microphone permission was not given.' : (e as Error).message) }
  }
  const finish = async (keep = true, partial = false) => {
    const m = rec.current; if (!m) return
    await new Promise<void>((res) => { m.onstop = () => res(); m.stop() }); rec.current = null; stopAll()
    if (!keep) { if (ticket.current) await cancelRecording(ticket.current.job); onClose(); router.refresh(); return }
    await send(partial)
  }
  finishRef.current = finish
  const send = async (partial = false) => {
    setState('uploading'); setPct(0)
    try { await upload(ticket.current!, new Blob(chunks.current, { type: 'audio/webm' }), partial, setPct); toast({ ok: true, message: 'Recording sent. Notes will appear here when the free server finishes (usually 30–60 minutes per hour of meeting).' }); onClose(); router.refresh() }
    catch (e) { setErr((e as Error).message); setState('failed') }
  }
  const keepCopy = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(chunks.current, { type: 'audio/webm' })); a.download = 'meeting-recording.webm'; a.click() }
  return (
    <Sheet title="Record this meeting" onClose={state === 'rec' ? () => toast({ ok: false, message: 'Stop the recording first.' }) : onClose}>
      {state === 'ready' && <>
        <label className="mb-3 flex min-h-12 items-start gap-3 rounded-xl bg-warn-bg p-3 text-sm text-warn"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-5 shrink-0" />
          <span><b>I have told everyone:</b> “This meeting is being recorded by NaukriSala Notes for our team notes.”</span></label>
        <fieldset className="mb-4 space-y-2"><legend className="mb-1 text-sm font-semibold">What to record</legend>
          {([[false, Mic, 'Room sound (this device’s microphone)', 'For in-person meetings, or a phone on speaker.'], [true, MonitorUp, 'Online meeting sound + my mic (laptop)', 'Chrome/Edge: pick the Meet / Zoom / Jitsi tab and tick “Share tab audio”.']] as const).map(([k, Icon, l, d]) => (
            <label key={l} className={`flex min-h-14 cursor-pointer gap-3 rounded-xl border p-3 ${tab === k ? 'border-blue bg-tint' : 'border-line'}`}><input type="radio" checked={tab === k} onChange={() => setTab(k)} className="mt-1 size-5" /><Icon size={20} className="mt-0.5 shrink-0" aria-hidden /><span><span className="block font-semibold">{l}</span><span className="block text-sm text-muted">{d}</span></span></label>))}
        </fieldset>
        {err && <p role="alert" className="mb-3 text-sm font-medium text-bad">{err}</p>}
        <button disabled={!consent} onClick={start} className={button('danger') + ' w-full'}><Mic size={18} /> Start recording</button>
        <p className="mt-2 text-center text-xs text-muted">Keep this screen open. Audio is saved small (32 kbps). Removing the note taker stops it.</p>
      </>}
      {state === 'rec' && <div className="text-center">
        <p className="flex items-center justify-center gap-2 text-lg font-semibold text-bad"><span className="size-3 animate-pulse rounded-full bg-red-600" aria-hidden /> Recording</p>
        <p className="my-4 text-5xl font-bold tabular-nums">{stamp(secs)}</p>
        <button onClick={() => void finish(true)} className={button('primary') + ' w-full'}><CircleStop size={18} /> Stop and make notes</button>
        <button onClick={() => { if (confirm('Throw away this recording?')) void finish(false) }} className={button('ghost', 'sm') + ' mt-2 w-full'}>Discard</button>
      </div>}
      {state === 'uploading' && <div><p className="mb-2 font-semibold">Sending to the free server… {pct}%</p><div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-blue" style={{ width: `${pct}%` }} /></div></div>}
      {state === 'failed' && <div><p role="alert" className="mb-3 text-sm font-medium text-bad">{err}</p>
        <div className="grid grid-cols-2 gap-2"><button onClick={() => void send()} className={button()}>Try again</button><button onClick={keepCopy} className={button('secondary')}><Download size={18} /> Save a copy</button></div></div>}
    </Sheet>
  )
}

export function UploadSheet({ meeting, onClose }: { meeting: string; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [pct, setPct] = useState(-1); const [err, setErr] = useState(''); const [msg, setMsg] = useState('')
  const audio = async (f: File) => {
    setErr('')
    if (f.size > 1024 ** 3) return setErr('This file is over 1 GB. Upload the meeting’s transcript file instead, or record with the CRM next time.')
    const r = await startRecording(meeting, 'upload_audio', f.name, f.size)
    if (!r?.ok) return setErr(r?.message ?? 'Could not start upload')
    setPct(0)
    try { await upload(r.data as Ticket, f, false, setPct); toast({ ok: true, message: 'Uploaded. Notes will appear here when the free server finishes.' }); onClose(); router.refresh() } catch (e) { setErr((e as Error).message); setPct(-1) }
  }
  const transcript = async (f: File) => {
    setErr('')
    const raw = await f.text()
    const segs = /\.(vtt|srt|sbv)$/i.test(f.name) || /-->/.test(raw) ? parseCaptions(raw) : parseTranscript(raw)
    if (!segs.length) return setErr('No lines found in this file. Use .vtt, .srt or a text file with “Name: words” lines.')
    const s = await saveNotes(meeting, { transcript: segs })
    if (!s?.ok) return setErr(s?.message ?? 'Could not save')
    const r = await startRecording(meeting, 'transcript', f.name)
    setMsg(r?.ok ? `${segs.length} lines saved. AI notes and tasks will be made by the free server.` : `${segs.length} lines saved. ${r?.message ?? ''}`)
    router.refresh()
  }
  return (
    <Sheet title="Upload recording or transcript" onClose={onClose}>
      <p className="mb-3 text-sm text-muted">For Google Meet, Zoom or Teams: download the platform’s recording or transcript, then add it here. Notes and proposed tasks are made automatically after.</p>
      <label className="card mb-3 flex min-h-16 cursor-pointer items-center gap-3 p-4"><Upload size={22} className="text-blue-text" aria-hidden /><span><span className="block font-semibold">Recording (audio or video, up to 1 GB)</span><span className="block text-sm text-muted">Transcribed on the free server: usually 30–60 min per hour.</span></span>
        <input type="file" accept="audio/*,video/*,.m4a,.mp3,.mp4,.webm,.ogg,.wav" className="sr-only" onChange={(e) => e.target.files?.[0] && audio(e.target.files[0])} /></label>
      <label className="card flex min-h-16 cursor-pointer items-center gap-3 p-4"><Upload size={22} className="text-blue-text" aria-hidden /><span><span className="block font-semibold">Transcript (.vtt, .srt, .txt)</span><span className="block text-sm text-muted">Fastest: only the AI notes step runs.</span></span>
        <input type="file" accept=".vtt,.srt,.sbv,.txt,text/plain,text/vtt" className="sr-only" onChange={(e) => e.target.files?.[0] && transcript(e.target.files[0])} /></label>
      {pct >= 0 && <div className="mt-3"><p className="mb-1 text-sm font-semibold">Uploading… {pct}%</p><div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-blue" style={{ width: `${pct}%` }} /></div></div>}
      {msg && <p className="mt-3 rounded-lg bg-ok-bg p-3 text-sm font-medium text-ok">{msg}</p>}
      {err && <p role="alert" className="mt-3 text-sm font-medium text-bad">{err}</p>}
    </Sheet>
  )
}

type Job = { id: string; status: string; stage: string | null; progress: number; error: string | null; created_at: string; duration_s: number | null; partial: boolean }
export function JobStatus({ meeting, initial }: { meeting: string; initial: Job[] }) {
  const router = useRouter(); const [jobs, setJobs] = useState(initial)
  const active = jobs.find((j) => ['waiting_upload', 'queued', 'processing'].includes(j.status))
  useEffect(() => { if (!active) return; const t = setInterval(async () => { const l = await meetingLive(meeting).catch(() => null); if (l) { setJobs(l.jobs as Job[]); if (!l.jobs.some((j) => ['queued', 'processing'].includes(j.status))) router.refresh() } }, 8000); return () => clearInterval(t) }, [active, meeting, router])
  const last = jobs[0]
  if (!last || (last.status === 'done' && !active) || last.status === 'deleted') return null
  if (last.status === 'failed') return <p className="mb-4 rounded-lg bg-bad-bg p-3 text-sm text-bad"><b>Notes could not be made.</b> {last.error} You can upload the recording or transcript again.</p>
  if (!active) return null
  const mins = active.duration_s ? Math.max(5, Math.round((active.duration_s / 60) * 0.75)) : null
  return (
    <div className="card mb-4 p-4">
      <p className="font-semibold">{active.status === 'waiting_upload' ? 'Recording in progress or waiting for upload' : active.status === 'queued' ? 'Waiting for the free server' : (active.stage ?? 'Working')}{active.partial && ' (partial recording)'}</p>
      <p className="text-sm text-muted">{active.status === 'processing' ? `Transcribing on free server — usually 30–60 minutes for a 1-hour meeting${mins ? ` (this one: about ${mins} min)` : ''}.` : 'It starts automatically. You can leave this page.'}</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-blue transition-all" style={{ width: `${Math.max(3, active.progress)}%` }} /></div>
    </div>
  )
}
