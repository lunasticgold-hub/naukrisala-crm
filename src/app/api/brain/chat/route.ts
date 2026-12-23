import Anthropic from '@anthropic-ai/sdk'
import { after } from 'next/server'
import { buildContext, cite, cleanActions, cost, mask, MAX_TOKENS, reserve, serverSecret, TOOL, type ModelId, type Usage } from '@/lib/brain-ai'
import type { AiAction, Msg } from '@/lib/brain-types'
import { db } from '@/lib/supabase'

// Brain chat. The Claude API key is read here, on the server, and nowhere else. It is never sent to the browser, logged or stored.
export const maxDuration = 60
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v) ? v : null)
const bad = (message: string, status = 400) => Response.json({ ok: false, message }, { status })

export async function POST(req: Request) {
  if (!(req.headers.get('content-type') ?? '').includes('application/json')) return bad('Send JSON.')
  const body = (await req.json().catch(() => null)) as { chat?: string; q?: string; task?: string; lead?: string } | null
  const q = typeof body?.q === 'string' ? body.q.trim() : ''
  if (q.length < 2 || q.length > 2000) return bad('Type a question (up to 2,000 characters).')
  const c = await db()
  const { data: auth } = await c.auth.getUser()
  if (!auth.user) return bad('Please log in again.', 401)
  const { data: me } = await c.from('users').select('id,full_name,role').eq('id', auth.user.id).maybeSingle()
  if (!me) return bad('Your login is switched off.', 403)
  let chat = uuid(body?.chat), task = uuid(body?.task), lead = uuid(body?.lead)
  const history: Anthropic.MessageParam[] = []
  if (chat) {
    const { data: ch } = await c.from('brain_chats').select('id,task_id,lead_id').eq('id', chat).eq('user_id', me.id).maybeSingle()
    if (!ch) return bad('Chat not found.', 404)
    task = ch.task_id; lead = ch.lead_id
    const { data: old } = await c.from('brain_messages').select('role,content').eq('chat_id', chat).order('id', { ascending: false }).limit(10)
    for (const m of (old ?? []).reverse()) {
      const text = mask(String(m.content).replace(/ ?\[\d+\]\(\/[^)]*\)/g, '').slice(0, 3000))
      const last = history[history.length - 1]
      if (last?.role === m.role) last.content += '\n\n' + text; else if (history.length || m.role === 'user') history.push({ role: m.role as 'user' | 'assistant', content: text })
    }
    if (history[history.length - 1]?.role === 'user') history.push({ role: 'assistant', content: '(No answer was given.)' })
  }

  /** Search-only answer: same chat, same screen, with a plain reason. */
  const search = async (reason: string, saved = false) => {
    const { data, error } = await c.rpc('brain_chat_search', { p_chat: chat, p_q: q, p_task: task, p_lead: lead, p_reason: reason, p_saved: saved })
    if (error) return { error: error.code === 'P0001' || error.code === '42501' ? error.message : 'Brain could not answer. Try again.' }
    const d = data as { chat: string; id: number }
    const { data: msg } = await c.from('brain_messages').select('*').eq('id', d.id).single()
    return { chat: d.chat, message: msg as Msg }
  }
  const line = (o: unknown) => new TextEncoder().encode(JSON.stringify(o) + '\n')
  const headers = { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' }
  const single = async (reason: string) => { const r = await search(reason); return 'error' in r ? bad(r.error!) : new Response(line({ t: 'done', ...r }), { headers }) }

  const secret = serverSecret()
  if (!secret) return single('not_connected')
  const { data: st } = await c.rpc('ai_status', { p_secret: secret })
  const status = st as { enabled: boolean; connected: boolean; model: ModelId } | null
  if (!status?.connected) return single('not_connected')
  if (!status.enabled) return single('off')

  const ctx = await buildContext(c, me, q, task, lead)
  const messages: Anthropic.MessageParam[] = [...history, { role: 'user', content: `${ctx.context}\n\n${mask(q)}` }]
  const hold = reserve(status.model, JSON.stringify(messages).length + ctx.system[0].text.length + 3000)
  const { data: b, error } = await c.rpc('ai_begin', { p_secret: secret, p_chat: chat, p_q: q, p_task: task, p_lead: lead, p_reserve: hold })
  if (error) return bad(error.code === 'P0001' ? error.message : 'Brain could not answer. Try again.')
  const begin = b as { ok: boolean; reason?: string; chat: string; day: string }
  if (!begin.ok) return single(begin.reason!)
  chat = begin.chat

  let out!: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({ start(ctl) { out = ctl } })
  const send = (o: unknown) => { try { out.enqueue(line(o)) } catch { /* the person closed the chat; the answer is still saved */ } }
  const work = (async () => {
    send({ t: 'start', chat })
    let text = '', notice: string | null = null, actions: AiAction[] = []
    const u: Usage = { tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0 }
    const finish = (content: string | null, extra: object = {}) => c.rpc('ai_finish', { p_secret: secret, p_chat: chat, p_day: begin.day, p_reserve: hold, p: { ...u, cost_usd: cost(status.model, u), model: status.model, content, ...extra } })
    try {
      const ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY!.trim(), timeout: 40_000, maxRetries: 1 })
      const s = ai.messages.stream({ model: status.model, max_tokens: MAX_TOKENS, system: ctx.system, tools: [TOOL], messages, output_config: { effort: 'low' } })
      s.on('streamEvent', (e) => {
        if (e.type === 'message_start') { const m = e.message.usage; u.tokens_in = m.input_tokens; u.cache_read = m.cache_read_input_tokens ?? 0; u.cache_write = m.cache_creation_input_tokens ?? 0; u.tokens_out = m.output_tokens }
        if (e.type === 'message_delta') u.tokens_out = e.usage.output_tokens
      })
      s.on('text', (d) => { text += d; send({ t: 'delta', text: d }) })
      const stop = setTimeout(() => s.abort(), 45_000)
      const final = await s.finalMessage().finally(() => clearTimeout(stop))
      for (const block of final.content) if (block.type === 'tool_use' && block.name === TOOL.name) actions = cleanActions(block.input, ctx.refs, { task, lead })
      if (final.stop_reason === 'refusal') { text = 'I cannot help with that one. Please ask your manager or Admin.'; actions = [] }
      else if (final.stop_reason === 'max_tokens') notice = 'The answer reached its length limit. Ask “continue” for the rest.'
      if (!text.trim()) text = actions.length ? 'Here is what I suggest. Check it, then tap to do it.' : 'I could not write an answer to that. Try asking in other words.'
    } catch (e) {
      const st = e instanceof Anthropic.APIError ? e.status : undefined
      console.error('brain ai', st ?? (e as Error).name)          // status only: no question, no key
      if (!text.trim()) {
        await finish(null)
        const r = await search('api_down', true)
        send('error' in r ? { t: 'error', message: r.error } : { t: 'done', ...r }); return
      }
      if (!u.tokens_out || u.tokens_out < text.length / 4) u.tokens_out = Math.ceil(text.length / 3)
      notice = 'The connection dropped, so this answer is not complete. Ask again if you need the rest.'
    }
    const { body: content, used } = cite(text, ctx.refs, ctx.system[0].text + ctx.context + q)
    const { data: id, error: fe } = await finish(content || 'I could not write an answer to that.', { notice, citations: used, proposals: actions })
    if (fe) { console.error('brain save', fe.code); send({ t: 'error', message: 'The answer could not be saved. Try again.' }); return }
    send({ t: 'done', chat, message: { id, role: 'assistant', content, mode: 'ai', notice, citations: used, proposals: actions, feedback: null, created_at: new Date().toISOString() } satisfies Msg })
  })().catch((e) => { console.error('brain route', (e as Error).message); send({ t: 'error', message: 'Brain could not answer. Try again.' }) }).finally(() => { try { out.close() } catch { /* closed */ } })
  after(() => work)
  return new Response(stream, { headers })
}
