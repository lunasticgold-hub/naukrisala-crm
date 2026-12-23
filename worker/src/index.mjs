// NaukriSala CRM free server. Runs on an always-free VM (or any always-on computer).
// - WhatsApp alerts through a linked device (Baileys, QR or pairing code), 1 message/second, daily cap from CRM settings
// - Receives meeting recordings, compresses them (Opus 32 kbps mono), transcribes them (faster-whisper),
//   writes notes + proposed tasks with a local AI model (Ollama), deletes old recordings (retention)
// It talks to the CRM database only through worker_* functions, with WORKER_TOKEN. No service key is needed.
import { createServer } from 'node:http'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { answerFromPages, summarize } from './notes.mjs'

const env = process.env
const need = (k) => { if (!env[k]) { console.error(`Missing ${k} in .env`); process.exit(1) } return env[k] }
const SUPABASE_URL = need('SUPABASE_URL'), ANON = need('SUPABASE_ANON_KEY'), TOKEN = need('WORKER_TOKEN')
const KEY = createHash('sha256').update(need('SESSION_SECRET')).digest()
const DATA = env.DATA_DIR || '/data', REC = path.join(DATA, 'recordings'), TMP = path.join(DATA, 'tmp'), SESSION = path.join(DATA, 'wa-session.enc')
const PUBLIC_URL = (env.PUBLIC_URL || '').replace(/\/$/, ''), CRM_ORIGIN = env.CRM_ORIGIN || 'https://naukrisala-crm.vercel.app'
const MAX_UPLOAD = Number(env.MAX_UPLOAD_MB || 1024) * 1024 * 1024, PORT = Number(env.PORT || 8080)
const STUB = env.STUB === '1' // local testing only: fake transcription + AI, no WhatsApp
const VERSION = '1.0.0'
const log = (...a) => console.log(new Date().toISOString(), ...a)
await fs.mkdir(REC, { recursive: true }); await fs.mkdir(TMP, { recursive: true })

// ---------------------------------------------------------------- database calls
export async function rpc(fn, args = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify({ p_token: TOKEN, ...args }), signal: AbortSignal.timeout(30000) })
  const t = await r.text()
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${t.slice(0, 300)}`)
  return t ? JSON.parse(t) : null
}

// ---------------------------------------------------------------- encryption for the WhatsApp session (AES-256-GCM, key never leaves this machine)
const enc = (text) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', KEY, iv); const ct = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64') }
const dec = (b64) => { const b = Buffer.from(b64, 'base64'), d = createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8') }

// ---------------------------------------------------------------- WhatsApp (Baileys linked device)
let wa = { sock: null, status: 'offline', starting: false, auth: null }
const mask = (n) => (n ? `+${n.slice(0, 2)} ••••• •••${n.slice(-2)}` : null)
async function waReport(p) { wa.status = p.status ?? wa.status; try { await rpc('worker_wa_state', { p }) } catch (e) { log('wa report failed', e.message) } }

async function loadAuth() {
  const B = await import('@whiskeysockets/baileys')
  let raw = null
  try { raw = dec(await fs.readFile(SESSION, 'utf8')) } catch { try { const b = await rpc('worker_backup_get'); if (b) raw = dec(b) } catch { /* no backup */ } }
  let data = raw && raw !== 'null' ? JSON.parse(raw, B.BufferJSON.reviver) : { creds: B.initAuthCreds(), keys: {} }
  let timer = null
  const save = () => { clearTimeout(timer); timer = setTimeout(() => fs.writeFile(SESSION, enc(JSON.stringify(data, B.BufferJSON.replacer)), { mode: 0o600 }).catch((e) => log('session save', e.message)), 500) }
  return {
    state: {
      get creds() { return data.creds },
      keys: {
        get: async (type, ids) => { const out = {}; for (const id of ids) { let v = data.keys[type]?.[id]; if (v && type === 'app-state-sync-key') v = B.proto.Message.AppStateSyncKeyData.fromObject(v); if (v) out[id] = v } return out },
        set: async (d) => { for (const t in d) { data.keys[t] ??= {}; for (const id in d[t]) { const v = d[t][id]; if (v) data.keys[t][id] = v; else delete data.keys[t][id] } } save() },
      },
    },
    saveCreds: save,
    registered: () => Boolean(data.creds?.registered || data.creds?.me),
    backup: () => rpc('worker_backup_save', { p_blob: enc(JSON.stringify(data, B.BufferJSON.replacer)) }),
    wipe: async () => { data = { creds: B.initAuthCreds(), keys: {} }; await fs.rm(SESSION, { force: true }); await rpc('worker_backup_save', { p_blob: enc('null') }).catch(() => {}) },
  }
}

async function startWA(pairPhone = null) {
  if (STUB || wa.starting || wa.sock) return
  wa.starting = true
  const B = await import('@whiskeysockets/baileys')
  wa.auth ??= await loadAuth()
  const { version } = await B.fetchLatestBaileysVersion().catch(() => ({ version: undefined }))
  const pino = (await import('pino')).default
  let qrShown = 0
  const sock = B.default({ version, auth: wa.auth.state, logger: pino({ level: 'warn' }), browser: B.Browsers.ubuntu('NaukriSala CRM'), markOnlineOnConnect: false, syncFullHistory: false, generateHighQualityLinkPreview: false })
  wa.sock = sock
  sock.ev.on('creds.update', wa.auth.saveCreds)
  sock.ev.on('connection.update', async (u) => {
    if (u.qr) {
      if (pairPhone && !wa.auth.registered()) {
        try { const code = await sock.requestPairingCode(pairPhone.replace(/\D/g, '')); await waReport({ status: 'pairing', pairing_code: code, qr: null }) } catch (e) { await waReport({ status: 'error', error: `Pairing code failed: ${e.message}` }) }
        pairPhone = null
      } else if (++qrShown <= 6) await waReport({ status: 'qr', qr: u.qr })
      else { sock.end(new Error('qr timeout')); await waReport({ status: 'offline', qr: null, error: 'The QR code expired. Tap Connect WhatsApp again.' }) }
    }
    if (u.connection === 'open') {
      wa.starting = false
      await waReport({ status: 'connected', number: mask(sock.user?.id?.split(':')[0]?.split('@')[0]), qr: null, pairing_code: null })
      wa.auth.backup().catch(() => {})
      log('WhatsApp connected')
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode
      wa.sock = null; wa.starting = false
      if (code === B.DisconnectReason.loggedOut) { await wa.auth.wipe(); await waReport({ status: 'logged_out', qr: null, number: null, error: 'WhatsApp was unlinked from the phone.' }) }
      else if (wa.auth.registered()) { await waReport({ status: 'connecting', qr: null }); setTimeout(() => startWA(), 5000) } // restart: reconnects without a new scan
      else if (wa.status !== 'offline') await waReport({ status: 'offline', qr: null })
    }
  })
  sock.ev.on('messages.update', async (ups) => {
    for (const x of ups) {
      const s = x.update?.status
      if (x.key?.fromMe && (s === 3 || s === 4 || s === 5)) await rpc('worker_wa_status', { p_provider_id: x.key.id, p_status: s === 3 ? 'delivered' : 'read' }).catch(() => {})
    }
  })
}
async function stopWA() {
  try { await wa.sock?.logout() } catch { wa.sock?.end?.(new Error('disconnect')) }
  wa.sock = null; wa.auth ??= await loadAuth(); await wa.auth.wipe()
  await waReport({ status: 'offline', qr: null, pairing_code: null, number: null, error: null })
}

let sending = false
async function sendLoop() {
  if (sending || wa.status !== 'connected' || !wa.sock) return
  sending = true
  try {
    const batch = (await rpc('worker_wa_claim', { p_limit: 5 })) ?? []
    for (const m of batch) {
      try {
        const jid = `${String(m.number).replace(/\D/g, '')}@s.whatsapp.net`
        const sent = await wa.sock.sendMessage(jid, { text: m.body })
        await rpc('worker_wa_report', { p_id: m.id, p_ok: true, p_provider_id: sent?.key?.id ?? null })
      } catch (e) { await rpc('worker_wa_report', { p_id: m.id, p_ok: false, p_error: String(e.message || e) }).catch(() => {}) }
      await new Promise((r) => setTimeout(r, 1100)) // max 1 message per second
    }
  } catch (e) { log('send loop', e.message) } finally { sending = false }
}

// ---------------------------------------------------------------- health check-in
async function diskInfo() {
  let total = 0, free = 0, rec = 0
  try { const s = await fs.statfs(DATA); total = s.blocks * s.bsize; free = s.bavail * s.bsize } catch { /* ignore */ }
  try { for (const f of await fs.readdir(REC)) rec += (await fs.stat(path.join(REC, f))).size } catch { /* ignore */ }
  return { disk_total: total, disk_free: free, recordings_bytes: rec }
}
let busy = null, lastJobAt = null, ollamaOk = null
async function heartbeat() {
  try {
    ollamaOk = STUB ? true : await fetch(`${env.OLLAMA_URL || 'http://localhost:11434'}/api/tags`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false)
    const r = await rpc('worker_heartbeat', { p: { version: VERSION, base_url: PUBLIC_URL, info: { ...(await diskInfo()), wa: wa.status, busy, last_job_at: lastJobAt, ollama: ollamaOk, jitsi_url: env.JITSI_URL || null, stub: STUB, whisper_threads: Number(env.WHISPER_THREADS || 4) } } })
    if (r?.wa_desired === 'connect' && !wa.sock) startWA()
    if (r?.wa_desired === 'pair' && !wa.sock) startWA(r.wa_pair_phone)
    if (r?.wa_desired === 'disconnect') await stopWA()
    for (const d of (await rpc('worker_commands')) ?? []) await fs.rm(path.join(REC, path.basename(d.path)), { force: true })
  } catch (e) { log('heartbeat failed', e.message) }
}

// ---------------------------------------------------------------- uploads + playback
const cors = { 'Access-Control-Allow-Origin': CRM_ORIGIN, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type' }
const reply = (res, code, body) => { res.writeHead(code, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x')
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end() }
    if (u.pathname === '/health') return reply(res, 200, { ok: true, version: VERSION, whatsapp: wa.status, busy: Boolean(busy) })
    const up = u.pathname.match(/^\/upload\/([0-9a-f-]{36})$/)
    if (up && req.method === 'POST') {
      if (Number(req.headers['content-length'] || 0) > MAX_UPLOAD) return reply(res, 413, { ok: false, error: `File is larger than ${env.MAX_UPLOAD_MB || 1024} MB` })
      const tmp = path.join(TMP, `${up[1]}.upload`)
      let size = 0
      req.on('data', (c) => { size += c.length; if (size > MAX_UPLOAD) req.destroy() })
      await pipeline(req, createWriteStream(tmp))
      const ok = await rpc('worker_job_upload_ok', { p_job: up[1], p_key: u.searchParams.get('k') ?? '', p_bytes: size, p_partial: u.searchParams.get('partial') === '1' })
      if (!ok?.ok) { await fs.rm(tmp, { force: true }); return reply(res, ok?.discarded ? 410 : 403, { ok: false, error: ok?.discarded ? 'Recording was discarded' : 'Upload link expired or wrong' }) }
      await fs.rename(tmp, path.join(TMP, `${up[1]}.in`))
      setTimeout(jobLoop, 100)
      return reply(res, 200, { ok: true, bytes: size })
    }
    const au = u.pathname.match(/^\/audio\/([0-9a-f-]{36})$/)
    if (au && req.method === 'GET') {
      const p = await rpc('worker_check_play', { p_job: au[1], p_key: u.searchParams.get('k') ?? '' })
      const file = p && path.join(REC, path.basename(p))
      if (!file || !existsSync(file)) return reply(res, 404, { ok: false })
      const size = (await fs.stat(file)).size, m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
      const start = m ? Number(m[1]) : 0, end = m && m[2] ? Number(m[2]) : size - 1
      res.writeHead(m ? 206 : 200, { ...cors, 'content-type': 'audio/ogg', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(m ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) })
      return createReadStream(file, { start, end }).pipe(res)
    }
    reply(res, 404, { ok: false })
  } catch (e) { log('http', e.message); try { reply(res, 500, { ok: false, error: 'Server error' }) } catch { /* closed */ } }
})

// ---------------------------------------------------------------- transcription jobs
const run = (cmd, args, onLine) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args); let out = '', err = '', buf = ''
  p.stdout.on('data', (d) => { out += d; buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); onLine?.(line) } })
  p.stderr.on('data', (d) => { err = (err + d).slice(-4000) })
  p.on('close', (c) => (c === 0 ? resolve(out) : reject(new Error(`${cmd} failed: ${err.slice(-600)}`))))
})
async function transcribe(job, audio) {
  if (STUB) return { duration: 95, segments: [
    { speaker: 'Speaker 1', start: 3, end: 9, text: 'Batch 9 starts on 14 January, sab log demo list ready rakho.', confidence: 0.91 },
    { speaker: 'Speaker 2', start: 10, end: 16, text: `${job.team?.[1]?.name?.split(' ')[0] ?? 'Riya'} will call the demo list by Friday.`, confidence: 0.88 },
    { speaker: 'Speaker 1', start: 17, end: 22, text: 'Fee sheet bhi share karna hai, owner abhi decide nahi hua.', confidence: 0.55 }] }
  const args = ['transcribe.py', '--audio', audio, '--model', job.whisper_model || 'large-v3-turbo', '--threads', String(env.WHISPER_THREADS || 4), '--vocab', (job.vocabulary || []).join(', '),
    '--language', env.WHISPER_LANGUAGE || 'auto', '--speakers', String(Math.max(1, (job.attendees || []).length))]
  let result = null
  await run(env.PYTHON || 'python3', args, (line) => {
    try { const m = JSON.parse(line); if (m.progress != null) rpc('worker_job_progress', { p_job: job.job, p_progress: 10 + Math.round(m.progress * 0.7), p_stage: m.stage || 'Transcribing', p_duration: m.duration ?? null }).catch(() => {}); if (m.segments) result = m } catch { /* not json */ }
  })
  if (!result) throw new Error('Transcriber gave no result')
  return result
}
async function jobLoop() {
  if (busy) return
  let job
  try { job = await rpc('worker_job_claim') } catch (e) { return log('claim failed', e.message) }
  if (!job) return
  busy = job.job
  const input = path.join(TMP, `${job.job}.in`), audio = path.join(REC, `${job.job}.ogg`)
  if (job.source === 'transcript') { // uploaded transcript: only the AI notes step
    try {
      const segs = Array.isArray(job.transcript) ? job.transcript : []
      if (!segs.length) throw new Error('The uploaded transcript is empty')
      await rpc('worker_job_progress', { p_job: job.job, p_progress: 40, p_stage: 'Writing notes and tasks (local AI)' })
      const notes = await summarize(job, segs, { stub: STUB, ollama: env.OLLAMA_URL || 'http://localhost:11434', fallbackUrl: env.LLM_FALLBACK_URL, fallbackKey: env.LLM_FALLBACK_KEY, fallbackModel: env.LLM_FALLBACK_MODEL })
      await rpc('worker_job_result', { p_job: job.job, p_transcript: segs, p_notes: notes.notes, p_tasks: notes.tasks, p_audio_path: null, p_audio_bytes: null, p_duration: Math.round(segs.at(-1)?.end ?? segs.at(-1)?.start ?? 0) })
      lastJobAt = new Date().toISOString()
    } catch (e) { await rpc('worker_job_fail', { p_job: job.job, p_error: e.message }).catch(() => {}) } finally { busy = null }
    return
  }
  try {
    if (!existsSync(input) && !existsSync(audio)) throw new Error('Recording file is missing on the free server (it may have restarted mid-upload). Upload it again.')
    await rpc('worker_job_progress', { p_job: job.job, p_progress: 3, p_stage: 'Compressing audio' })
    if (existsSync(input)) { await run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libopus', '-b:a', '32k', audio]); await fs.rm(input, { force: true }) }
    await rpc('worker_job_progress', { p_job: job.job, p_progress: 10, p_stage: 'Transcribing on the free server' })
    const t = await transcribe(job, audio)
    await rpc('worker_job_progress', { p_job: job.job, p_progress: 82, p_stage: 'Writing notes and tasks (local AI)' })
    const notes = await summarize(job, t.segments, { stub: STUB, ollama: env.OLLAMA_URL || 'http://localhost:11434', fallbackUrl: env.LLM_FALLBACK_URL, fallbackKey: env.LLM_FALLBACK_KEY, fallbackModel: env.LLM_FALLBACK_MODEL })
    const bytes = (await fs.stat(audio)).size
    await rpc('worker_job_result', { p_job: job.job, p_transcript: t.segments, p_notes: notes.notes, p_tasks: notes.tasks, p_audio_path: path.basename(audio), p_audio_bytes: bytes, p_duration: Math.round(t.duration || 0) })
    lastJobAt = new Date().toISOString(); log('job done', job.job, notes.tasks.length, 'tasks')
  } catch (e) {
    log('job failed', job.job, e.message)
    await rpc('worker_job_fail', { p_job: job.job, p_error: e.message }).catch(() => {})
  } finally { busy = null }
}

// ---------------------------------------------------------------- retention + backup
// Ask Brain: one question at a time, answered only from the Brain pages the CRM sent (with citations), or "no answer".
let asking = false
async function askLoop() {
  if (asking) return
  asking = true
  try {
    const q = await rpc('worker_ask_claim')
    if (!q) return
    const cfg = { stub: STUB, ollama: env.OLLAMA_URL || 'http://localhost:11434', fallbackUrl: env.LLM_FALLBACK_URL, fallbackKey: env.LLM_FALLBACK_KEY, fallbackModel: env.LLM_FALLBACK_MODEL }
    const a = await answerFromPages(q, cfg).catch((e) => { log('ask failed', e.message); return { answered: false, answer: '', citations: [] } })
    await rpc('worker_ask_result', { p_id: q.id, p_answered: a.answered, p_answer: a.answer, p_cited: a.citations })
  } catch (e) { log('ask loop', e.message) } finally { asking = false }
}

async function retention() {
  try {
    for (const r of (await rpc('worker_retention_due')) ?? []) { await fs.rm(path.join(REC, path.basename(r.path)), { force: true }); await rpc('worker_recording_deleted', { p_job: r.job, p_reason: 'retention' }) }
  } catch (e) { log('retention', e.message) }
}

server.listen(PORT, () => log(`free server ${VERSION} on :${PORT}${STUB ? ' (STUB MODE)' : ''}`))
await heartbeat()
if (!STUB) { wa.auth = await loadAuth(); if (wa.auth.registered()) startWA() }
setInterval(heartbeat, 30_000)
setInterval(sendLoop, 3_000)
setInterval(jobLoop, 15_000); jobLoop()
setInterval(askLoop, 4_000)
setInterval(retention, 6 * 3600_000); setTimeout(retention, 60_000)
setInterval(() => wa.auth?.registered() && wa.auth.backup().catch(() => {}), 24 * 3600_000)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { log('stopping'); wa.sock?.end?.(undefined); server.close(); setTimeout(() => process.exit(0), 500) })
