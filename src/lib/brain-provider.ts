import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { apiKey, FREE_MODELS, MAX_TOKENS, MODELS, TOOL, type ModelId, type Usage } from './brain-ai'

export type Turn = { role: 'user' | 'assistant'; content: string }
export type Answer = { model: ModelId; tool: unknown; stop: 'end' | 'length' | 'refusal' }
/** status 429 = the free limit is used up for now. */
export class AiError extends Error { constructor(public status: number, public detail = '') { super('ai ' + status) } }
type Opts = { system: Anthropic.TextBlockParam[]; messages: Turn[]; usage: Usage; onText: (t: string) => void }

export async function streamAnswer(model: ModelId, o: Opts): Promise<Answer> {
  if (MODELS[model].provider === 'claude') return claude(model, o)
  // Each free model has its own small limit. If one is full or fails before it wrote anything, the next one answers.
  const chain = [model, ...FREE_MODELS.filter((m) => m !== model)]; const end = Date.now() + 45_000
  let limited = false, last = new AiError(0), wrote = false
  for (const m of chain) {
    const left = end - Date.now(); if (left < 4000) break
    try { return await groq(m, { ...o, onText: (t) => { wrote = true; o.onText(t) } }, Math.min(25_000, left)) }
    catch (e) {
      last = e instanceof AiError ? e : new AiError(0)
      if (wrote || last.status === 401 || last.status === 403) throw last
      limited ||= last.status === 429 || last.status === 413
    }
  }
  throw limited ? new AiError(429) : last
}

async function claude(model: ModelId, o: Opts): Promise<Answer> {
  const s = new Anthropic({ apiKey: apiKey('claude')!, timeout: 40_000, maxRetries: 1 }).messages.stream({ model, max_tokens: MAX_TOKENS.claude, system: o.system, tools: [TOOL], messages: o.messages, output_config: { effort: 'low' } })
  s.on('streamEvent', (e) => {
    if (e.type === 'message_start') { const m = e.message.usage; o.usage.tokens_in = m.input_tokens; o.usage.cache_read = m.cache_read_input_tokens ?? 0; o.usage.cache_write = m.cache_creation_input_tokens ?? 0; o.usage.tokens_out = m.output_tokens }
    if (e.type === 'message_delta') o.usage.tokens_out = e.usage.output_tokens
  })
  s.on('text', o.onText)
  const stop = setTimeout(() => s.abort(), 45_000)
  try {
    const f = await s.finalMessage(); const t = f.content.find((b) => b.type === 'tool_use')
    return { model, tool: t?.type === 'tool_use' && t.name === TOOL.name ? t.input : null, stop: f.stop_reason === 'refusal' ? 'refusal' : f.stop_reason === 'max_tokens' ? 'length' : 'end' }
  } catch (e) { throw new AiError(e instanceof Anthropic.APIError ? e.status ?? 0 : 0) } finally { clearTimeout(stop) }
}

type Chunk = { choices?: { delta?: { content?: string | null; tool_calls?: { index: number; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[]; usage?: GroqUsage | null; x_groq?: { usage?: GroqUsage | null }; error?: { message?: string } }
type GroqUsage = { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens?: number } | null }
const groqBody = (model: ModelId) => ({ model, ...(model.startsWith('openai/') ? { reasoning_effort: 'medium', include_reasoning: false } : { reasoning_effort: 'none' }) })
const groqUrl = () => (process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1') + '/chat/completions'
const groqHead = () => ({ 'content-type': 'application/json', authorization: `Bearer ${apiKey('groq')}` })

async function groq(model: ModelId, o: Opts, ms: number): Promise<Answer> {
  const signal = AbortSignal.timeout(ms)
  const r = await fetch(groqUrl(), { method: 'POST', signal, headers: groqHead(), body: JSON.stringify({
    ...groqBody(model), stream: true, stream_options: { include_usage: true }, max_completion_tokens: MAX_TOKENS.groq, temperature: 0.3,
    messages: [{ role: 'system', content: o.system.map((s) => s.text).join('\n') }, ...o.messages],
    tools: [{ type: 'function', function: { name: TOOL.name, description: TOOL.description, parameters: TOOL.input_schema } }], tool_choice: 'auto',
  }) })
  if (!r.ok || !r.body) throw new AiError(r.status)
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', args = '', name = '', finish = ''
  for (;;) {
    const { value, done } = await rd.read(); if (done) break
    buf += dec.decode(value, { stream: true }); const lines = buf.split('\n'); buf = lines.pop() ?? ''
    for (const l of lines) {
      if (!l.startsWith('data:')) continue
      const d = l.slice(5).trim(); if (!d || d === '[DONE]') continue
      const j = JSON.parse(d) as Chunk
      if (j.error) throw new AiError(500)
      const u = j.usage ?? j.x_groq?.usage
      if (u) { const c = u.prompt_tokens_details?.cached_tokens ?? 0; o.usage.tokens_in = u.prompt_tokens - c; o.usage.cache_read = c; o.usage.tokens_out = u.completion_tokens }
      const ch = j.choices?.[0]; if (!ch) continue
      if (ch.delta?.content) o.onText(ch.delta.content)
      for (const t of ch.delta?.tool_calls ?? []) if (t.index === 0) { name += t.function?.name ?? ''; args += t.function?.arguments ?? '' }
      if (ch.finish_reason) finish = ch.finish_reason
    }
  }
  if (!finish) throw new AiError(0)
  let tool: unknown = null
  if (name === TOOL.name) try { tool = JSON.parse(args) } catch { /* broken suggestion: the written answer still stands */ }
  return { model, tool, stop: finish === 'length' ? 'length' : 'end' }
}

/** One tiny question, to check that the key works. Returns 200 or the error status. */
export async function testKey(model: ModelId): Promise<{ status: number; detail: string }> {
  try {
    if (MODELS[model].provider === 'claude') { await new Anthropic({ apiKey: apiKey('claude')!, timeout: 20_000, maxRetries: 1 }).messages.create({ model, max_tokens: 200, output_config: { effort: 'low' }, messages: [{ role: 'user', content: 'Reply with the word OK.' }] }); return { status: 200, detail: '' } }
    const r = await fetch(groqUrl(), { method: 'POST', signal: AbortSignal.timeout(20_000), headers: groqHead(), body: JSON.stringify({ ...groqBody(model), max_completion_tokens: 300, messages: [{ role: 'user', content: 'Reply with the word OK.' }] }) })
    return { status: r.status, detail: '' }
  } catch (e) { return { status: e instanceof Anthropic.APIError ? e.status ?? 0 : 0, detail: e instanceof Error ? e.message : '' } }
}
