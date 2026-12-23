// Local stand-in for the Groq (free) and Claude APIs (streaming), so Brain chat can be tested without a key, limits or cost. Never used in production.
import http from 'node:http'
const last = { calls: [], fail: 0, limit: 0 }
http.createServer((req, res) => {
  const raw = []; req.on('data', (d) => raw.push(d)); req.on('end', () => {
    const buf = Buffer.concat(raw), b = buf.toString()
    if (req.url === '/_hear') { last.hear = JSON.parse(b); return res.end('ok') }        // what the speech model answers next
    if (req.url === '/_full') { last.full = JSON.parse(b); return res.end('ok') }        // models whose free limit is used up
    if (req.url.includes('/audio/transcriptions')) {
      const field = (n) => b.match(new RegExp(`name="${n.replace(/[[\\]]/g, '\\$&')}"\r\n\r\n([^\r]*)`))?.[1]
      const model = field('model'); (last.audio ??= []).push({ model, bytes: buf.length, format: field('response_format'), prompt: field('prompt'), name: b.match(/filename="([^"]+)"/)?.[1], magic: buf.subarray(buf.indexOf('\r\n\r\n') + 4).subarray(0, 4).toString('hex') })
      if (req.headers.authorization !== 'Bearer local-test-key') { res.writeHead(401); return res.end('{}') }
      if (last.full?.includes(model)) { res.writeHead(429, { 'retry-after': '900' }); return res.end('{"error":{"message":"limit"}}') }
      if (last.hear?.status) { res.writeHead(last.hear.status); return res.end('{}') }
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(last.hear ?? { text: '', segments: [{ start: 1, end: 4, text: ' Batch 9 will start on 14 January.', avg_logprob: -0.2, no_speech_prob: 0.01 }, { start: 5, end: 9, text: ' Tanisha will call the demo list by Friday, number 98765 43210.', avg_logprob: -0.9, no_speech_prob: 0.02 }, { start: 10, end: 12, text: ' Thank you.', avg_logprob: -1.4, no_speech_prob: 0.9 }] }))
    }
    if (req.url === '/_last') return res.end(JSON.stringify(last))
    if (req.url === '/_fail') { last.fail = Number(b); return res.end('ok') }
    if (req.url === '/_broken') { last.broken = Number(b); return res.end('ok') }
    if (req.url === '/_limit') { last.limit = Number(b); return res.end('ok') }
    const p = JSON.parse(b || '{}')
    const key = req.headers['x-api-key'] ?? (req.headers.authorization ?? '').replace('Bearer ', '')
    last.calls.push({ key, body: p }); if (last.calls.length > 40) last.calls.shift()
    if (key !== 'local-test-key') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}') }
    if (last.fail > 0) { last.fail--; res.writeHead(529, { 'content-type': 'application/json' }); return res.end('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}') }
    const usage = { input_tokens: 1200, output_tokens: 1, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0 }
    const groq = req.url.includes('chat/completions')
    if (groq && last.limit > 0) { last.limit--; res.writeHead(429, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"Rate limit reached"}}') }
    if (groq && last.full?.includes(p.model)) { res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '40' }); return res.end('{"error":{"message":"limit"}}') }
    if (groq && p.response_format?.type === 'json_object') {
      const u = p.messages.at(-1).content, line = (re) => u.split('\n').find((l) => re.test(l))?.replace(/^\[[^\]]*\] [^:]*: /, '') ?? ''
      const note = { summary: ['The team fixed the batch date.', 'The demo list needs calls.'], decisions: ['Batch 9 starts on 14 January'], discussion: ['Demo list'], open_questions: ['Who owns the fee sheet?'],
        action_items: [{ task: 'Call the demo list', owner: 'Tanisha', deadline: '2026-12-25', quote: line(/demo list/i) }, { task: 'Share the fee sheet', owner: 'Zoya', deadline: 'soon', quote: line(/batch 9/i) }, { task: 'Invented work', owner: 'Tanisha', deadline: '2027-01-02', quote: 'this was never said by anyone' }] }
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ choices: [{ message: { content: last.broken-- > 0 ? '{"summary": ' : JSON.stringify(note) } }] }))
    }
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
