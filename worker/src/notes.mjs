// Meeting notes with a local open model (Ollama). Strict JSON. Every task must quote the transcript; owners are matched
// to CRM people by name; anything unsure is flagged for the Admin instead of guessed.
const SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    decisions: { type: 'array', items: { type: 'string' } },
    discussion: { type: 'array', items: { type: 'string' } },
    open_questions: { type: 'array', items: { type: 'string' } },
    action_items: { type: 'array', items: { type: 'object', properties: {
      task: { type: 'string' }, owner: { type: 'string' }, deadline: { type: 'string' }, quote: { type: 'string' } }, required: ['task', 'owner', 'deadline', 'quote'] } },
  },
  required: ['summary', 'decisions', 'discussion', 'open_questions', 'action_items'],
}
const stamp = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()

function prompt(job, text, partOf) {
  return [
    { role: 'system', content: `You write meeting notes for NaukriSala, an Indian training and placement company. The meeting may be in English, Hindi or Hinglish. Write notes in simple English.
Rules:
- summary: 5 to 8 short lines.
- decisions: each with who decided, only if clearly decided.
- action_items: ONLY things someone clearly agreed or was asked to do. "quote" must be copied word for word from the transcript line that created it. Never invent tasks.
- owner: the person's name as said in the meeting, or "not stated".
- deadline: YYYY-MM-DD if a date or day is clearly said (today is ${job.today}), else "not stated".
- Team members: ${(job.team || []).map((t) => t.name).join(', ')}.
${partOf ? `This is part ${partOf} of a longer meeting.` : ''}
Answer with JSON only.` },
    { role: 'user', content: `Meeting: ${job.title}\n\nTranscript:\n${text}` },
  ]
}

async function ollama(url, model, messages) {
  const r = await fetch(`${url}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(45 * 60_000),
    body: JSON.stringify({ model, messages, stream: false, format: SCHEMA, options: { temperature: 0.1, num_ctx: 16384 } }) })
  if (!r.ok) throw new Error(`Local AI: ${r.status} ${(await r.text()).slice(0, 200)}`)
  return JSON.parse((await r.json()).message.content)
}
// Optional free-tier API, OpenAI-compatible. Used only if the Admin turned it on in Settings; never a paid key by default.
async function fallback(cfg, messages) {
  const r = await fetch(`${cfg.fallbackUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', signal: AbortSignal.timeout(120_000),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.fallbackKey}` },
    body: JSON.stringify({ model: cfg.fallbackModel, messages, temperature: 0.1, response_format: { type: 'json_object' } }) })
  if (!r.ok) throw new Error(`Fallback AI: ${r.status}`)
  return JSON.parse((await r.json()).choices[0].message.content)
}

export function matchOwner(name, team) {
  const n = norm(name)
  if (!n || n === 'not stated' || n === 'unknown') return null
  const exact = team.filter((t) => norm(t.name) === n)
  if (exact.length === 1) return exact[0]
  const first = team.filter((t) => norm(t.name).split(' ')[0] === n.split(' ')[0])
  return first.length === 1 ? first[0] : null // two people with the same first name: let the Admin pick
}
export function findQuote(quote, segments) {
  const q = norm(quote)
  if (q.length < 6) return null
  for (const s of segments) if (norm(s.text).includes(q.slice(0, 60))) return s
  return null
}

export function stubNotes(job, segments) {
  const s = segments.find((x) => /will|karna|karo|by /i.test(x.text)) ?? segments[0]
  return { summary: `Discussed ${job.title}. ${segments.length} points were covered.`, decisions: ['Batch 9 starts on 14 January — decided in the meeting'], discussion: segments.map((x) => x.text.slice(0, 80)), open_questions: ['Who owns the fee sheet?'],
    action_items: [{ task: 'Call the demo list', owner: (job.team?.[1]?.name ?? 'not stated').split(' ')[0], deadline: 'not stated', quote: s.text },
      { task: 'Share the fee sheet', owner: 'not stated', deadline: 'not stated', quote: segments.at(-1).text },
      { task: 'Invented task that was never said', owner: 'Riya', deadline: '2027-01-02', quote: 'this sentence is not in the meeting' }] }
}

export async function summarize(job, segments, cfg) {
  const lines = segments.map((s) => `[${stamp(s.start)}] ${s.speaker}: ${s.text}`)
  const chunks = []; let cur = ''
  for (const l of lines) { if ((cur + l).length > 24000 && cur) { chunks.push(cur); cur = '' } cur += l + '\n' }
  if (cur) chunks.push(cur)
  const model = job.llm_model || 'qwen2.5:7b-instruct'
  const ask = async (msgs) => {
    if (cfg.stub) return stubNotes(job, segments)
    try { return await ollama(cfg.ollama, model, msgs) } catch (e) {
      if (job.llm_fallback === 'on' && cfg.fallbackUrl && cfg.fallbackKey) return fallback(cfg, msgs)
      throw e
    }
  }
  const parts = []
  for (let i = 0; i < chunks.length; i++) parts.push(await ask(prompt(job, chunks[i], chunks.length > 1 ? `${i + 1} of ${chunks.length}` : null)))
  let out = parts[0]
  if (parts.length > 1) {
    const merged = await ask([{ role: 'system', content: 'Combine these partial meeting summaries into one summary of 5 to 8 lines. Answer JSON {"summary": "...", "decisions": [], "discussion": [], "open_questions": [], "action_items": []}. Keep decisions and open questions, remove repeats. Leave action_items empty.' },
      { role: 'user', content: JSON.stringify(parts.map((p) => ({ summary: p.summary, decisions: p.decisions, open_questions: p.open_questions }))) }])
    out = { ...merged, discussion: parts.flatMap((p) => p.discussion ?? []).slice(0, 30), action_items: parts.flatMap((p) => p.action_items ?? []) }
  }
  const team = job.team || []
  const tasks = []
  for (const a of out.action_items ?? []) {
    const seg = findQuote(a.quote, segments)
    if (!seg || !String(a.task || '').trim()) continue // no quote in the transcript = not a real task
    const who = matchOwner(a.owner, team)
    tasks.push({ title: String(a.task).slice(0, 200), owner_id: who?.user_id ?? null, owner_name: a.owner || 'not stated', deadline: /^\d{4}-\d{2}-\d{2}$/.test(a.deadline) ? a.deadline : 'not stated', quote: seg.text, ts: Math.round(seg.start) })
  }
  const arr = (x) => (Array.isArray(x) ? x.map(String).filter(Boolean).slice(0, 30) : [])
  return { notes: { summary: String(out.summary || '').slice(0, 3000), decisions: arr(out.decisions), discussion: arr(out.discussion), open_questions: arr(out.open_questions), model: cfg.stub ? 'stub' : model }, tasks }
}
