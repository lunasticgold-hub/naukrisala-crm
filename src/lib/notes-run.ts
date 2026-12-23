import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { apiKey, mask, serverSecret } from './brain-ai'
import { SUPABASE_KEY, SUPABASE_URL } from './env'
import type { Seg } from './meetings'
import { chunks, cleanNote, hint, makeTasks, mergePrompt, notePrompt, toSegs, waitFrom, type Note, type Person } from './notes-ai'

/** Only Groq's Free plan. It cannot charge money: over a limit it answers "wait", and the job waits. Each model has its own limit. */
const EARS = ['whisper-large-v3', 'whisper-large-v3-turbo'] // most accurate for Hindi/Hinglish first
const WRITERS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']
const base = () => process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1'
const head = () => ({ authorization: `Bearer ${apiKey('groq')}` })

class Wait extends Error { constructor(public seconds: number) { super('wait') } }
class Stop extends Error {}
const KEY_BAD = 'The AI key was refused. The Admin checks it in Settings → Brain AI.'

type Work = { job: string; title: string; today: string; vocabulary: string[] | null; team: Person[] } & (
  | { step: 'audio'; n: number; url: string; path: string; start: number; seconds: number } | { step: 'notes'; segments: Seg[] | null; done: Note[]; duration: number | null })

/** Works through waiting recordings, one small step at a time. Each step is saved, so a stop never loses work. */
export async function runNotes(ms = 170_000) {
  const secret = serverSecret(); if (!secret || !apiKey('groq')) return
  const c = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const rpc = async (fn: string, a: object = {}) => { const { data, error } = await c.rpc(fn, { p_secret: secret, ...a }); if (error) throw new Error(`db ${fn} ${error.code}`); return data }
  const end = Date.now() + ms
  while (Date.now() < end) {
    let w: Work | null
    try { w = await rpc('notes_claim') as Work | null } catch (e) { console.error('notes', (e as Error).message); return }
    if (!w) return
    try {
      if (w.step === 'audio') await rpc('notes_part_done', { p_job: w.job, p_n: w.n, p_segments: await listen(w) })
      else await write(w, rpc)
    } catch (e) {
      // Only the reason is logged, never what was said.
      try {
        if (e instanceof Wait) await rpc('notes_wait', { p_job: w.job, p_seconds: e.seconds })
        else { const known = e instanceof Stop; if (!known) console.error('notes', w.step, (e as Error).name, (e as Error).message.slice(0, 120)); await rpc('notes_fail', { p_job: w.job, p_error: known ? e.message : 'The free AI service did not answer. Try again in a while.', p_final: known }) }
      } catch (x) { console.error('notes', (x as Error).message); return }
    }
  }
}

async function listen(w: Extract<Work, { step: 'audio' }>): Promise<Seg[]> {
  // The address was saved by a browser, so it must be our own private storage and nothing else.
  const u = URL.canParse(w.url ?? '') ? new URL(w.url) : null
  if (!u || u.origin !== new URL(SUPABASE_URL).origin || u.pathname !== `/storage/v1/object/sign/recordings/${w.path}`) throw new Stop('This recording cannot be opened. Upload it again.')
  const a = await fetch(u, { signal: AbortSignal.timeout(60_000), redirect: 'error' })
  if (a.status === 400 || a.status === 404) throw new Stop('The recording file is not available any more. Upload it again.')
  if (!a.ok) throw new Error(`audio ${a.status}`)
  const file = await a.blob(); let wait = Infinity
  for (const model of EARS) {
    const f = new FormData()
    f.append('file', file, w.path.split('/').pop()!); f.append('model', model); f.append('response_format', 'verbose_json'); f.append('timestamp_granularities[]', 'segment')
    f.append('temperature', '0'); f.append('prompt', hint(w.vocabulary ?? [], w.team.map((t) => t.name)))
    const r = await fetch(base() + '/audio/transcriptions', { method: 'POST', headers: head(), body: f, signal: AbortSignal.timeout(90_000) })
    if (r.ok) return toSegs(await r.json(), Number(w.start))
    if (r.status === 429) { wait = Math.min(wait, waitFrom(r.headers.get('retry-after'), 300)); continue }
    if (r.status === 401 || r.status === 403) throw new Stop(KEY_BAD)
    if (r.status === 400 || r.status === 413 || r.status === 415) throw new Stop('The speech service could not read this recording. Save a copy as MP3 or M4A and upload it.')
    throw new Error(`speech ${r.status}`)
  }
  throw new Wait(wait)
}

async function ask(messages: { role: string; content: string }[]): Promise<{ note: Note; model: string }> {
  let wait = Infinity, last = 'ai'
  for (const model of WRITERS) {
    let r: Response
    try {
      r = await fetch(base() + '/chat/completions', { method: 'POST', headers: { ...head(), 'content-type': 'application/json' }, signal: AbortSignal.timeout(60_000), body: JSON.stringify({ model, messages, temperature: 0.1, max_completion_tokens: 2800,
        response_format: { type: 'json_object' }, ...(model.startsWith('openai/') ? { reasoning_effort: 'low', include_reasoning: false } : { reasoning_effort: 'none' }) }) })
    } catch (e) { last = (e as Error).name; continue }
    if (r.status === 429) { wait = Math.min(wait, waitFrom(r.headers.get('retry-after'))); continue }
    if (r.status === 401 || r.status === 403) throw new Stop(KEY_BAD)
    if (!r.ok) { last = `ai ${r.status}`; continue }
    try { const j = await r.json(); const note = cleanNote(JSON.parse(j.choices[0].message.content)); if (note.summary) return { note, model } } catch { /* broken answer: ask the next one */ }
    last = 'ai answer'
  }
  if (wait < Infinity) throw new Wait(wait)
  throw new Error(last)
}

async function write(w: Extract<Work, { step: 'notes' }>, rpc: (fn: string, a?: object) => Promise<unknown>) {
  const segs = w.segments ?? []
  if (!segs.some((s) => s.text?.trim())) throw new Stop(w.duration == null ? 'The transcript is empty.' : 'No speech was heard in this recording. Check the microphone, or that “Share tab audio” was ticked.')
  const sent = segs.map((s) => ({ ...s, text: mask(s.text) })) // phone numbers and emails are not needed for notes
  const parts = chunks(sent), i = w.done.length
  if (i < parts.length) {
    const { note } = await ask(notePrompt(w, parts[i], parts.length > 1 ? `${i + 1} of ${parts.length}` : null))
    await rpc('notes_note_done', { p_job: w.job, p_i: i, p_total: parts.length, p_note: note }); return
  }
  const all = w.done.map(cleanNote); let out = all[0], model = WRITERS[0]
  if (all.length > 1) { const m = await ask(mergePrompt(w.title, all)); model = m.model; out = { ...m.note, discussion: all.flatMap((p) => p.discussion).slice(0, 30), action_items: all.flatMap((p) => p.action_items) } }
  await rpc('notes_result', { p_job: w.job, p_transcript: segs, p_notes: { summary: out.summary, decisions: out.decisions, discussion: out.discussion, open_questions: out.open_questions, model }, p_tasks: makeTasks(out.action_items, segs, sent.map((s) => s.text), w.team) })
}
