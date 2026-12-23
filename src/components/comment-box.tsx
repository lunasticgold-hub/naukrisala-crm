'use client'

import { Mic, MicOff, Pencil } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { editCallComment } from '@/lib/lead-actions'
import { COMMENT_CHIPS, type Call } from '@/lib/leads'
import { useToast } from './client'
import { button, inputClass } from './ui'

const MAX = 1000
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: (e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void; onend: () => void; onerror: (e: { error: string }) => void }

/** Free-text comment with quick chips and voice typing (only where the browser supports it). Never opens the keyboard by itself. */
export function CommentBox({ value, onChange, required, error }: { value: string; onChange: (v: string) => void; required?: string; error?: string }) {
  const [voice, setVoice] = useState(false); const [on, setOn] = useState(false); const [why, setWhy] = useState(''); const rec = useRef<Rec | null>(null); const now = useRef(value); now.current = value
  useEffect(() => { const w = window as unknown as Record<string, unknown>; setVoice(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition)); return () => rec.current?.stop() }, [])
  const add = (t: string) => { const v = now.current.trimEnd(); onChange((v ? v + (/[.,!?]$/.test(v) ? ' ' : ', ') : '') .concat(t).slice(0, MAX)) }
  const talk = () => {
    if (on) { rec.current?.stop(); return }
    const w = window as unknown as Record<string, new () => Rec>; const r = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)()
    r.lang = 'en-IN'; r.interimResults = false; r.continuous = true
    r.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) { const t = e.results[i][0].transcript.trim(); if (t) add(t) } }
    r.onend = () => setOn(false); r.onerror = (e) => { setOn(false); setWhy(e.error === 'not-allowed' ? 'Microphone is blocked for this site. Allow it in the browser, or type.' : e.error === 'no-speech' ? '' : 'Voice typing did not work. Please type.') }
    rec.current = r; setWhy(''); try { r.start(); setOn(true) } catch { setWhy('Voice typing did not start. Please type.') }
  }
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor="call-comment" className="text-sm font-medium">Comment <span className="font-normal text-muted">{required ? '(required)' : '(optional)'}</span></label>
        {voice && <button type="button" onClick={talk} aria-pressed={on} className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold ${on ? 'bg-bad-bg text-bad' : 'text-blue-text hover:bg-tint'}`}>{on ? <><MicOff size={16} /> Stop</> : <><Mic size={16} /> Speak</>}</button>}
      </div>
      <textarea id="call-comment" value={value} maxLength={MAX} onChange={(e) => onChange(e.target.value)} rows={2} aria-invalid={error ? true : undefined} aria-describedby={error ? 'call-comment-error' : undefined}
        placeholder="Add a comment… e.g. Father will decide after salary, call Sunday 11 AM" className={inputClass + ' h-auto py-2'} />
      <div className="mt-1 flex items-start justify-between gap-3 text-xs text-muted"><span>{on ? 'Listening… speak now' : why || (required ?? '')}</span><span className="tabular-nums">{value.length}/{MAX}</span></div>
      {error && <p id="call-comment-error" role="alert" className="shake mt-1 text-sm font-medium text-bad">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">{COMMENT_CHIPS.map((c) => <button key={c} type="button" onClick={() => add(c)} className="min-h-10 rounded-full border border-line px-3 text-sm font-medium hover:bg-tint">{c}</button>)}</div>
    </div>
  )
}

/** A saved comment on a call. The caller can fix it for 24 hours. */
export function CallComment({ call, mine }: { call: Call & { comment_edited_at?: string | null }; mine: boolean }) {
  const [edit, setEdit] = useState(false); const [text, setText] = useState(call.note ?? ''); const [err, setErr] = useState(''); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  const can = mine && Date.now() - new Date(call.created_at).getTime() < 864e5
  if (edit) return (
    <div className="mt-2">
      <textarea aria-label="Edit comment" value={text} maxLength={MAX} rows={2} onChange={(e) => setText(e.target.value)} className={inputClass + ' h-auto py-2'} />
      {err && <p role="alert" className="mt-1 text-sm font-medium text-bad">{err}</p>}
      <div className="mt-2 flex gap-2"><button onClick={() => { setEdit(false); setErr(''); setText(call.note ?? '') }} className={button('secondary', 'sm')}>Cancel</button>
        <button disabled={busy} onClick={() => go(async () => { const r = await editCallComment(call.id, call.lead_id, text); if (r?.ok) { toast(r); setEdit(false); setErr(''); router.refresh() } else setErr(r?.message ?? 'Could not save.') })} className={button('primary', 'sm')}>Save comment</button></div>
    </div>)
  return (
    <div className="mt-1.5 flex items-start gap-2">
      <p className="min-w-0 flex-1 break-words text-sm">{call.note || <span className="text-muted">No comment</span>}{call.comment_edited_at && <span className="ml-1.5 text-xs text-muted">(edited)</span>}</p>
      {can && <button onClick={() => setEdit(true)} className="flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text hover:bg-tint"><Pencil size={14} /> {call.note ? 'Edit' : 'Add'}</button>}
    </div>
  )
}
