'use client'

import { CircleStop, Download, Mic, MonitorUp, Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { addPart, cancelRecording, finishRecording, meetingLive, retryNotes, startRecording } from '@/lib/free-actions'
import { browserDb } from '@/lib/browser-supabase'
import { saveNotes } from '@/lib/meeting-actions'
import { parseCaptions, parseTranscript, stamp } from '@/lib/meetings'
import { Sheet, useToast } from './client'
import { button } from './ui'

/** Audio is saved in parts of 10 minutes while the meeting runs, so a closed browser never loses more than the last part. */
const PART = 600
type Part = { n: number; blob: Blob; ext: string; start: number; seconds: number; saved: boolean }
class Discarded extends Error {}
async function save(job: string, p: Part) {
  const path = `${job}/${p.n}.${p.ext}`
  const { error } = await browserDb().storage.from('recordings').upload(path, p.blob, { contentType: p.blob.type.split(';')[0] || 'audio/webm' })
  if (error && !/exists|duplicate/i.test(error.message)) throw new Error('Could not save the recording. Check the internet; it is still on this device.')
  const r = await addPart(job, p.n, path, p.blob.size, p.start, p.seconds)
  if (r?.discarded) throw new Discarded('The Admin discarded this recording.')
  if (!r?.ok) throw new Error(r?.message ?? 'Could not save the recording. Check the internet.')
  p.saved = true
}

export function RecordSheet({ meeting, onClose }: { meeting: string; onClose: () => void }) {
  const router = useRouter(); const toast = useToast()
  const [consent, setConsent] = useState(false); const [tab, setTab] = useState(false); const [state, setState] = useState<'ready' | 'rec' | 'uploading' | 'failed'>('ready')
  const [secs, setSecs] = useState(0); const [saved, setSaved] = useState(0); const [total, setTotal] = useState(0); const [err, setErr] = useState('')
  const rec = useRef<{ stop: () => Promise<void>; from: number } | null>(null), parts = useRef<Part[]>([]), job = useRef(''), out = useRef<MediaStream | null>(null), streams = useRef<MediaStream[]>([]), lock = useRef<{ release: () => Promise<void> } | null>(null), started = useRef(0), busy = useRef<Promise<unknown>>(Promise.resolve()), wasPartial = useRef(false), total0 = useRef(0)
  const stopAll = () => { streams.current.forEach((s) => s.getTracks().forEach((t) => t.stop())); void lock.current?.release().catch(() => {}) }
  useEffect(() => () => stopAll(), [])
  // Leaving the page would lose the last minutes: ask first.
  useEffect(() => { if (state === 'ready') return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f) }, [state])
  const now = () => (Date.now() - started.current) / 1000
  const saveAll = () => (busy.current = busy.current.catch(() => {}).then(async () => { for (const p of parts.current) if (!p.saved) { await save(job.current, p); setSaved((n) => n + 1) } }))
  const begin = () => {
    const mime = ['audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) ?? ''
    const m = new MediaRecorder(out.current!, { mimeType: mime || undefined, audioBitsPerSecond: 32000 }), data: Blob[] = [], from = now(), n = total0.current++
    m.ondataavailable = (e) => { if (e.data.size) data.push(e.data) }
    m.start(10_000)
    rec.current = { from, stop: () => new Promise<void>((res) => {
      m.onstop = () => {
        const seconds = Math.max(0.1, now() - from), type = (m.mimeType || 'audio/webm').split(';')[0]
        if (data.length) { parts.current.push({ n, blob: new Blob(data, { type }), ext: type.includes('mp4') ? 'mp4' : type.includes('ogg') ? 'ogg' : 'webm', start: Math.round(from * 10) / 10, seconds: Math.min(1700, Math.round(seconds * 10) / 10), saved: false }); setTotal(parts.current.length) }
        res()
      }
      if (m.state === 'inactive') m.onstop(new Event('stop')); else m.stop()
    }) }
  }
  // The next part starts before the last one ends, so no word is lost in between.
  const nextPart = async () => { const old = rec.current!; begin(); await old.stop(); saveAll().catch(() => {}) }
  const nextRef = useRef(nextPart); nextRef.current = nextPart
  useEffect(() => { if (state !== 'rec') return; const t = setInterval(() => { setSecs(Math.round(now())); if (rec.current && now() - rec.current.from >= PART) void nextRef.current() }, 1000); return () => clearInterval(t) }, [state])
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
    }, 5000)
    return () => clearInterval(t)
  }, [state, meeting, toast])
  const start = async () => {
    setErr('')
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      streams.current = [mic]; out.current = mic
      if (tab) {
        const scr = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        streams.current.push(scr)
        if (!scr.getAudioTracks().length) throw new Error('No meeting sound was shared. Choose the meeting tab and tick “Share tab audio”.')
        const ctx = new AudioContext(), dest = ctx.createMediaStreamDestination()
        ctx.createMediaStreamSource(mic).connect(dest); ctx.createMediaStreamSource(new MediaStream(scr.getAudioTracks())).connect(dest)
        out.current = dest.stream
      }
      const r = await startRecording(meeting, 'recorder')
      if (!r?.ok) { stopAll(); setErr(r?.message ?? 'Could not start'); return }
      job.current = (r.data as { job: string }).job; started.current = Date.now(); begin(); setState('rec')
      lock.current = await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').catch(() => null) ?? null
    } catch (e) { stopAll(); setErr((e as Error).message.includes('Permission') || (e as Error).name === 'NotAllowedError' ? 'Microphone permission was not given.' : (e as Error).message) }
  }
  const finish = async (keep = true, partial = false) => {
    const m = rec.current; if (!m) return
    rec.current = null; await m.stop(); stopAll()
    if (!keep) { await busy.current.catch(() => {}); await cancelRecording(job.current); onClose(); router.refresh(); return }
    wasPartial.current = partial; await send()
  }
  finishRef.current = finish
  const send = async () => {
    setState('uploading'); setErr('')
    try {
      await saveAll()
      const r = await finishRecording(job.current, parts.current.length, wasPartial.current)
      if (!r?.ok) throw new Error(r?.message ?? 'Could not finish. Try again.')
      toast({ ok: true, message: 'Recording saved. The notes will appear here by themselves; you can leave this page.' }); onClose(); router.refresh()
    } catch (e) { if (e instanceof Discarded) { toast({ ok: false, message: e.message }); onClose(); router.refresh() } else { setErr((e as Error).message); setState('failed') } }
  }
  const keepCopy = () => parts.current.forEach((p, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(p.blob); a.download = `meeting-part-${p.n + 1}.${p.ext}`; a.click() }, i * 400))
  return (
    <Sheet title="Record this meeting" onClose={state === 'rec' ? () => toast({ ok: false, message: 'Stop the recording first.' }) : state === 'uploading' ? () => toast({ ok: false, message: 'Saving the recording. One moment.' }) : onClose}>
      {state === 'ready' && <>
        <label className="mb-3 flex min-h-12 items-start gap-3 rounded-xl bg-warn-bg p-3 text-sm text-warn"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-5 shrink-0" />
          <span><b>I have told everyone:</b> “This meeting is being recorded by NaukriSala Notes for our team notes.”</span></label>
        <fieldset className="mb-4 space-y-2"><legend className="mb-1 text-sm font-semibold">What to record</legend>
          {([[false, Mic, 'Room sound (this device’s microphone)', 'For in-person meetings, or a phone on speaker.'], [true, MonitorUp, 'Online meeting sound + my mic (laptop)', 'Chrome/Edge: pick the Meet or Zoom tab and tick “Share tab audio”.']] as const).map(([k, Icon, l, d]) => (
            <label key={l} className={`flex min-h-14 cursor-pointer gap-3 rounded-xl border p-3 ${tab === k ? 'border-blue bg-tint' : 'border-line'}`}><input type="radio" checked={tab === k} onChange={() => setTab(k)} className="mt-1 size-5" /><Icon size={20} className="mt-0.5 shrink-0" aria-hidden /><span><span className="block font-semibold">{l}</span><span className="block text-sm text-muted">{d}</span></span></label>))}
        </fieldset>
        {err && <p role="alert" className="mb-3 text-sm font-medium text-bad">{err}</p>}
        <button disabled={!consent} onClick={start} className={button('danger') + ' w-full'}><Mic size={18} /> Start recording</button>
        <p className="mt-2 text-center text-xs text-muted">Keep this screen open. When you stop, the audio goes to Groq, a free online AI service, to write the transcript and notes.</p>
      </>}
      {state === 'rec' && <div className="text-center">
        <p className="flex items-center justify-center gap-2 text-lg font-semibold text-bad"><span className="size-3 animate-pulse rounded-full bg-red-600" aria-hidden /> Recording</p>
        <p className="my-4 text-5xl font-bold tabular-nums">{stamp(secs)}</p>
        {saved > 0 && <p className="mb-3 text-sm text-muted">First {stamp(saved * PART)} already saved</p>}
        <button onClick={() => void finish(true)} className={button('primary') + ' w-full'}><CircleStop size={18} /> Stop and make notes</button>
        <button onClick={() => { if (confirm('Throw away this recording?')) void finish(false) }} className={button('ghost', 'sm') + ' mt-2 w-full'}>Discard</button>
      </div>}
      {state === 'uploading' && <div><p className="mb-2 font-semibold">Saving the recording… part {Math.min(saved + 1, total)} of {total}</p><Bar pct={total ? (saved / total) * 100 : 0} /></div>}
      {state === 'failed' && <div><p role="alert" className="mb-3 text-sm font-medium text-bad">{err}</p>
        <div className="grid grid-cols-2 gap-2"><button onClick={() => void send()} className={button()}>Try again</button><button onClick={keepCopy} className={button('secondary')}><Download size={18} /> Save a copy</button></div></div>}
    </Sheet>
  )
}

const Bar = ({ pct }: { pct: number }) => <div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-blue transition-all" style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} /></div>

const RAW: Record<string, [string, string]> = { mp3: ['mp3', 'audio/mpeg'], m4a: ['m4a', 'audio/mp4'], mp4: ['mp4', 'audio/mp4'], wav: ['wav', 'audio/wav'], webm: ['webm', 'audio/webm'], ogg: ['ogg', 'audio/ogg'] }
/** Takes only the sound out of a recording and cuts it into small parts, all inside the browser. The video never leaves the device. */
async function* cut(f: File): AsyncGenerator<Part & { of: number }> {
  const M = await import('mediabunny')
  const input = new M.Input({ source: new M.BlobSource(f), formats: M.ALL_FORMATS })
  let length = 0
  try { if (!(await input.getPrimaryAudioTrack())) throw new Error('none'); length = await input.computeDuration() } catch (e) { throw new Error((e as Error).message === 'none' ? 'This file has no sound in it.' : 'This file could not be opened. Use an MP3, M4A, MP4, WAV or WebM file.') }
  if (!(length > 0.5)) throw new Error('This recording is empty.')
  if (length > 4 * 3600) throw new Error('This recording is longer than 4 hours. Upload it in smaller pieces.')
  const of = Math.ceil(length / PART)
  try {
    for (let n = 0; n < of; n++) {
      const start = n * PART, end = Math.min(length, start + PART), target = new M.BufferTarget(), output = new M.Output({ format: new M.WebMOutputFormat(), target })
      const c = await M.Conversion.init({ input, output, trim: { start, end }, video: { discard: true }, audio: { codec: 'opus', numberOfChannels: 1, bitrate: 32000, forceTranscode: true } })
      if (!c.isValid) throw new Error('codec')
      await c.execute()
      yield { n, of, blob: new Blob([target.buffer!], { type: 'audio/webm' }), ext: 'webm', start, seconds: Math.max(0.1, Math.round((end - start) * 10) / 10), saved: false }
    }
  } catch (e) {
    // An older browser cannot cut audio. A short, small file can still go as it is.
    const raw = RAW[f.name.split('.').pop()?.toLowerCase() ?? '']
    if (raw && f.size <= 25 * 1024 ** 2 && length <= 1700 && of > 0) { yield { n: 0, of: 1, blob: new Blob([f], { type: raw[1] }), ext: raw[0], start: 0, seconds: Math.round(length * 10) / 10, saved: false }; return }
    console.error('cut', (e as Error).message)
    throw new Error('This browser cannot prepare this file. Open the CRM in Chrome or Edge on a laptop and upload it there, or upload the transcript.')
  } finally { input.dispose() }
}

export function UploadSheet({ meeting, onClose }: { meeting: string; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [pct, setPct] = useState(-1); const [err, setErr] = useState(''); const [msg, setMsg] = useState('')
  const audio = async (f: File) => {
    setErr(''); setMsg('')
    if (f.size > 1024 ** 3) return setErr('This file is over 1 GB. Upload the meeting’s transcript file instead, or record with the CRM next time.')
    setPct(1); let job = ''
    try {
      let count = 0
      for await (const p of cut(f)) {
        if (!job) { const r = await startRecording(meeting, 'upload_audio', f.name, f.size); if (!r?.ok) throw new Error(r?.message ?? 'Could not start upload'); job = (r.data as { job: string }).job }
        for (let t = 1; ; t++) try { await save(job, p); break } catch (e) { if (t === 3 || e instanceof Discarded) throw e; await new Promise((r) => setTimeout(r, 2000 * t)) }
        count++; setPct((count / p.of) * 100)
      }
      const r = await finishRecording(job, count, false); if (!r?.ok) throw new Error(r?.message ?? 'Could not finish. Try again.')
      toast({ ok: true, message: 'Uploaded. The notes will appear here by themselves; you can leave this page.' }); onClose(); router.refresh()
    } catch (e) { if (job) await cancelRecording(job).catch(() => {}); setErr((e as Error).message); setPct(-1) }
  }
  const transcript = async (f: File) => {
    setErr('')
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
    <Sheet title="Upload recording or transcript" onClose={pct >= 0 ? () => toast({ ok: false, message: 'Saving the recording. One moment.' }) : onClose}>
      <p className="mb-3 text-sm text-muted">For Google Meet, Zoom or Teams: download the platform’s recording or transcript, then add it here. Groq, a free online AI service, turns it into notes and proposed tasks.</p>
      <label className="card mb-3 flex min-h-16 cursor-pointer items-center gap-3 p-4"><Upload size={22} className="text-blue-text" aria-hidden /><span><span className="block font-semibold">Recording (audio or video, up to 1 GB)</span><span className="block text-sm text-muted">Only the sound is sent. Keep this page open until it is saved.</span></span>
        <input type="file" accept="audio/*,video/*,.m4a,.mp3,.mp4,.webm,.ogg,.wav" className="sr-only" onChange={(e) => e.target.files?.[0] && audio(e.target.files[0])} /></label>
      <label className="card flex min-h-16 cursor-pointer items-center gap-3 p-4"><Upload size={22} className="text-blue-text" aria-hidden /><span><span className="block font-semibold">Transcript (.vtt, .srt, .txt)</span><span className="block text-sm text-muted">Fastest: only the notes have to be written.</span></span>
        <input type="file" accept=".vtt,.srt,.sbv,.txt,text/plain,text/vtt" className="sr-only" onChange={(e) => e.target.files?.[0] && transcript(e.target.files[0])} /></label>
      {pct >= 0 && <div className="mt-3"><p className="mb-1 text-sm font-semibold">Preparing and saving the sound… {Math.round(pct)}%</p><Bar pct={pct} /></div>}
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
    const quiet = t0 > 0 && t0 - new Date(active.part_at ?? active.created_at).getTime() > (PART + 180) * 1000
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
      <p className="font-semibold">{active.stage ?? 'Working'}{active.partial && ' (partial recording)'}</p>
      <p className="text-sm text-muted">{waiting ? `Continues by itself at about ${clock(active.next_run_at!)}.` : active.error?.startsWith('The AI key') ? active.error : 'Usually a few minutes. You can leave this page; you get a notification when the notes are ready.'}</p>
      <div className="mt-2"><Bar pct={active.progress} /></div>
    </div>
  )
}
