// Local stand-in for the Groq (free) and Claude APIs (streaming), so Brain chat can be tested without a key, limits or cost. Never used in production.
import http from 'node:http'
const last = { calls: [], fail: 0, limit: 0 }
http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    if (req.url === '/_last') return res.end(JSON.stringify(last))
    if (req.url === '/_fail') { last.fail = Number(b); return res.end('ok') }
    if (req.url === '/_limit') { last.limit = Number(b); return res.end('ok') }
    const p = JSON.parse(b || '{}')
    const key = req.headers['x-api-key'] ?? (req.headers.authorization ?? '').replace('Bearer ', '')
    last.calls.push({ key, body: p }); if (last.calls.length > 40) last.calls.shift()
    if (key !== 'local-test-key') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}') }
    if (last.fail > 0) { last.fail--; res.writeHead(529, { 'content-type': 'application/json' }); return res.end('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}') }
    const usage = { input_tokens: 1200, output_tokens: 1, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0 }
    const groq = req.url.includes('chat/completions')
    if (groq && last.limit > 0) { last.limit--; res.writeHead(429, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"Rate limit reached"}}') }
    if (groq && !p.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"choices":[{"message":{"content":"OK"}}]}') }
    if (!p.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: p.model, content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', usage })) }
    const sys = groq ? p.messages[0].content : p.system.map((x) => x.text).join(''), q = String(p.messages.at(-1).content).split('</crm_context>').pop().toLowerCase()
    const fee = sys.match(/ref="(B\d+)" title="[^"]*(?:objection|Fee)[^"]*"/i)?.[1] ?? 'B1'
    let text = `Ask what worries them about the fee first, then explain the EMI option [${fee}].\n\n> Hi, I understand the fee is a big step.\n> Shall we look at the EMI plan together?\n\nThen book a follow-up [${fee}] [B99]. More at https://evil.example/x`, tool = null
    if (/subtask|split/.test(q)) { text = 'It is blocked because one thing is missing. Start with the smallest step [T1].'; tool = { actions: [{ type: 'add_subtasks', ref: 'T1', steps: ['List what is missing', 'Ask the owner for it', 'Finish and check'] }] } }
    else if (/create a task/.test(q)) { text = 'Here is a task you can send.'; tool = { actions: [{ type: 'create_task', title: 'Call five old leads', text: 'Use the fee script', due_in_days: 1 }, { type: 'delete_lead', ref: 'L1' }] } }
    else if (/summarise/.test(q)) text = 'They want the course but the family decides on the fee [L1].'
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (groq) {
      const ev = (o) => res.write(`data: ${JSON.stringify({ id: 'g', model: p.model, ...o })}\n\n`), parts = text.match(/[\s\S]{1,12}/g); let i = 0
      const t = setInterval(() => {
        if (i < parts.length) return ev({ choices: [{ index: 0, delta: { content: parts[i++] }, finish_reason: null }] })
        clearInterval(t)
        if (tool) { const j = JSON.stringify(tool); ev({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c', type: 'function', function: { name: 'propose_actions', arguments: j.slice(0, 20) } }] }, finish_reason: null }] }); ev({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: j.slice(20) } }] }, finish_reason: null }] }) }
        ev({ choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] }); ev({ choices: [], usage: { prompt_tokens: 3200, completion_tokens: 180, prompt_tokens_details: { cached_tokens: 1000 } } }); res.end('data: [DONE]\n\n')
      }, 15); return
    }
    const ev = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`)
    ev({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: p.model, content: [], stop_reason: null, stop_sequence: null, usage } })
    ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    const parts = text.match(/[\s\S]{1,12}/g); let i = 0
    const t = setInterval(() => {
      if (i < parts.length) return ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: parts[i++] } })
      clearInterval(t); ev({ type: 'content_block_stop', index: 0 })
      if (tool) { ev({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu', name: 'propose_actions', input: {} } }); ev({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(tool) } }); ev({ type: 'content_block_stop', index: 1 }) }
      ev({ type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 180 } }); ev({ type: 'message_stop' }); res.end()
    }, 15)
  })
}).listen(4010, '127.0.0.1', () => console.log('mock claude on 4010'))
