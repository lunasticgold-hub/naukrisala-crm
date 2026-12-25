// NaukriSala note taker: the helper on the server. It asks the CRM every few seconds what to do, starts the meeting bot (Vexa),
// and hands the written words back. It only makes outgoing calls, so the server needs no open port.
// Sound and page pictures exist only in memory (see compose.yml). Nothing that was said, no link and no key is ever logged.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { accessSync, constants, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'

const env = (k, d) => process.env[k] || d || (() => { console.error(`${k} is missing`); process.exit(1) })()
const BOT = env('BOT_DIR', '/app/core/meetings/services/bot')
const CRM = env('CRM_URL').replace(/\/$/, ''), KEY = env('CRM_KEY'), TOKEN = env('NOTE_TAKER_KEY')
const REDIS = env('REDIS_URL', 'redis://redis:6379'), STT = env('STT_URL', 'http://stt:9000'), PORT = Number(env('AGENT_PORT', '9100'))
const START = env('BOT_START', '/app/agent/bot.sh')
const VERSION = env('VEXA_VERSION', 'v0.12.28')
const SCRATCH = env('SCRATCH_DIRS', '/tmp,/app/storage').split(',')
const { createClient } = createRequire(`${BOT}/package.json`)('redis')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (...a) => console.log(new Date().toISOString(), ...a)

const redis = createClient({ url: REDIS }); redis.on('error', () => {})
const sub = redis.duplicate(); sub.on('error', () => {})
await redis.connect(); await sub.connect()

/** The meeting being worked on. */
let cur = null
let health = { ok: false }, lastCheck = 0

const post = async (path, body, ms = 10_000) => { const r = await fetch(STT + path, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`speech ${r.status}`); return r.json() }
async function crm(p) {
  const r = await fetch(`${CRM}/rest/v1/rpc/note_bot_sync`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ p_token: TOKEN, p }), signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new Error(`CRM ${r.status}`)
  return r.json()
}
function wipe() { for (const d of SCRATCH) try { for (const f of readdirSync(d)) if (!/^\.X11|^pulse|^\.X\d/.test(f)) rmSync(`${d}/${f}`, { recursive: true, force: true }) } catch { /* not there */ } }

const WHY = { awaiting_admission_timeout: 'not_admitted', awaiting_admission_rejected: 'refused', evicted: 'removed_or_ended', left_alone: 'alone', max_bot_time_exceeded: 'too_long', stopped: 'stopped' }
function why(e) {
  if (/recaptcha/i.test(e.reason ?? '')) return 'google_check'
  if (/selector|locate/i.test(e.reason ?? '')) return 'page_changed'
  return WHY[e.completion_reason] ?? 'join_failed'
}
// The bot reports here: joining → awaiting_admission → active → completed | failed.
createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c }); req.on('end', () => {
    res.end('{}')
    if (!cur || req.headers['x-internal-secret'] !== cur.secret) return
    let e; try { e = JSON.parse(b) } catch { return }
    if (e.status === 'joining') set('joining'); else if (e.status === 'awaiting_admission') set('lobby')
    else if (e.status === 'active') { cur.from ??= Date.now(); set('listening') }
    else if (e.status === 'needs_help') cur.help = true
    else if (e.status === 'completed' || e.status === 'failed') { cur.why = cur.help && e.status === 'failed' && e.completion_reason === 'join_failure' ? 'google_check' : why(e); cur.got = cur.from != null; if (e.status === 'failed') say('technical reason:', String(e.reason ?? '').replace(/https?:\/\/\S+|[a-z]{3}-[a-z]{4}-[a-z]{3}/g, '(link)').split('\n')[0].slice(0, 200)) }
  })
}).listen(PORT, '127.0.0.1')
function set(s) { if (cur && cur.status !== s) { cur.status = s; say('status', s) } }

const NAMELESS = /^(speaker|unknown|channel|seg|participant|ch)[\s_:#-]*\d*$/i
async function join(o) {
  wipe(); await post('/clear', {}).catch(() => {}); await post('/words', { words: (o.words ?? []).join(', ') }).catch(() => {})
  const id = Math.floor(Math.random() * 2 ** 40)
  cur = { run: o.run, secret: randomUUID(), id, status: 'joining', why: null, got: false, from: null, tickets: new Map(), out: new Map(), waiting: 0, lost: 0, child: null, gone: false }
  const c = cur
  await sub.subscribe(`tc:meeting:${id}:mutable`, (m) => {
    let x; try { x = JSON.parse(m).segment } catch { return }
    if (!x?.completed || !x.text) return
    const at = (t) => Math.max(0, Math.round((Date.parse(t) - (c.from ?? Date.now())) / 100) / 10)
    for (const k of x.text.match(/speech-ticket-\d+/g) ?? []) c.tickets.set(k, { id: `${x.segment_id}${k}`.slice(-120), speaker: NAMELESS.test(x.speaker ?? '') ? '' : String(x.speaker ?? '').slice(0, 80), start: at(x.absolute_start_time), end: at(x.absolute_end_time) })
  })
  const config = {
    platform: 'google_meet', meetingUrl: o.url, botName: o.name, nativeMeetingId: 'meeting', connectionId: randomUUID(), meeting_id: id, redisUrl: REDIS,
    meetingApiCallbackUrl: `http://127.0.0.1:${PORT}/bot`, internalSecret: c.secret, transcribeEnabled: true, transcriptionServiceUrl: STT,
    // No sound is ever kept: recording off, the diagnostic "tape" off (it is on by default in Vexa), and no upload address at all.
    recordingEnabled: false, captureSignalEnabled: false, voiceAgentEnabled: false, cameraEnabled: false, videoReceiveEnabled: false,
    automaticLeave: { waitingRoomTimeout: 600_000, noOneJoinedTimeout: 600_000, everyoneLeftTimeout: 300_000 },
  }
  // Long speech is handed over in pieces of up to 24 seconds, cut at a quiet moment; every piece is written down once.
  const e = { ...process.env, VEXA_BOT_CONFIG: JSON.stringify(config), VEXA_CAPTURE_SIGNAL: '0', BOT_SPEAKER_MIN_AUDIO_SEC: '3600', BOT_SPEAKER_MAX_BUFFER_SEC: '24', BOT_SPEAKER_SUBMIT_INTERVAL_SEC: '2', BOT_SPEAKER_CONFIRM_THRESHOLD: '1', BOT_SPEAKER_IDLE_TIMEOUT_SEC: '4', BOT_MAX_ACTIVE_MS: String(4 * 3600e3) }
  for (const k of ['NOTE_TAKER_KEY', 'CRM_KEY', 'CRM_URL']) delete e[k]
  c.child = spawn(START, { env: e, stdio: ['ignore', process.env.BOT_LOG ? 'inherit' : 'ignore', process.env.BOT_LOG ? 'inherit' : 'ignore'], detached: true })
  c.child.on('exit', (code, sig) => { if (!c.why) say('bot ended without a reason, code', code ?? sig); kill(c, 'SIGKILL'); c.gone = true; c.why ??= 'crashed'; say('bot closed:', c.why); wipe(); void begin(c) })
  c.child.on('error', (x) => { say('bot could not start:', x.code); c.gone = true; c.why = 'crashed' })
}
const kill = (c, s) => { try { process.kill(-c.child.pid, s) } catch { /* already gone */ } }
async function leave(discard) {
  const c = cur; if (!c) return
  if (discard) { c.discard = true; c.out.clear(); c.tickets.clear(); await post('/clear', {}).catch(() => {}) }
  if (c.leaving || c.gone) return
  c.leaving = true; c.why = 'stopped'; say('leaving')
  await redis.publish(`bot_commands:meeting:${c.id}`, JSON.stringify({ action: 'leave' })).catch(() => {})
  setTimeout(() => { if (!c.gone) kill(c, 'SIGTERM') }, 5000); setTimeout(() => { if (!c.gone) kill(c, 'SIGKILL') }, 8000)
}
/** The bot and its browser are gone: the speech service may load its model now (it matters only in "after" mode). */
async function begin(c) { for (let i = 0; i < 60 && cur === c && !c.begun; i++) { c.begun = await post('/go', {}).then(() => true).catch(() => false); if (!c.begun) await sleep(2000) } }
/** Collects finished text from the speech service. */
async function collect(c) {
  const r = await post('/texts', { have: c.have ?? [] }).catch(() => null); if (!r) return
  c.have = []
  for (const [k, t] of Object.entries(r.texts)) {
    const s = c.tickets.get(k)
    if (!s) { if (c.gone) { c.have.push(k); if (t.text) c.lost++ } continue } // its place in the meeting is not known yet
    if (t.text || t.unclear) c.out.set(s.id, { ...s, text: t.text || '', lang: t.language, unclear: t.unclear })
    c.tickets.delete(k); c.have.push(k)
  }
  c.waiting = r.waiting
  // The speech service was restarted and its memory with it: say so instead of waiting for words that cannot come.
  if (c.gone && !r.waiting && c.tickets.size) { if (Date.now() - (c.short ??= Date.now()) > 60_000) { say('pieces lost:', c.tickets.size); c.lost += c.tickets.size; c.tickets.clear(); c.why = 'crashed' } } else c.short = undefined
}

/** Once a day and at the start: does the whole chain still work? A failure shows in the CRM the same day. */
async function check() {
  lastCheck = Date.now(); const h = { at: new Date().toISOString(), version: VERSION, bot: false, speech: false, browser: false, meet: false }
  try { accessSync(START, constants.X_OK); accessSync(`${BOT}/dist/index.js`); accessSync(process.env.VEXA_BROWSER_UTILS_PATH || '/app/browser-utils.global.js'); h.bot = true } catch { /* the bot's own files are missing */ }
  h.speech = await fetch(STT + '/health', { signal: AbortSignal.timeout(8000) }).then((r) => r.ok).catch(() => false)
  const r = await new Promise((done) => {
    const p = spawn('node', [new URL('./check.mjs', import.meta.url).pathname], { stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: process.env.HOME ?? '/tmp', BOT_DIR: BOT, MEET_URL: process.env.MEET_URL ?? '', PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? '' } })
    let o = ''; p.stdout.on('data', (d) => { o += d }); const t = setTimeout(() => p.kill('SIGKILL'), 60_000); p.on('close', () => { clearTimeout(t); try { done(JSON.parse(o)) } catch { done({}) } }); p.on('error', () => done({}))
  })
  health = { ...h, ...r, ok: h.bot && h.speech && r.browser === true && r.meet === true }; say('check', JSON.stringify(health))
}

process.on('SIGTERM', async () => { await leave(false); await sleep(6000); process.exit(0) })
say('note taker helper started', VERSION)
// The speech model needs up to a few minutes to load after a start. Checking before that would be a false alarm.
for (let i = 0; i < 60 && !(await fetch(STT + '/health', { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false)); i++) await sleep(3000)
await check()
let bad = 0
for (;;) {
  const c = cur; let wait = 10
  try {
    if (!c && Date.now() - lastCheck > (health.ok ? 24 : 1) * 3600e3) await check()
    if (c) {
      await collect(c)
      // It has left, and every waiting piece is written down: finished.
      if (c.gone && c.status !== 'done') { const over = c.discard || (!c.waiting && !c.tickets.size) || Date.now() - (c.end ??= Date.now()) > 6 * 3600e3; if (c.gone) set('writing'); if (over && !c.out.size) c.status = 'done' }
    }
    const segs = c ? [...c.out.values()].slice(0, 100) : []
    const o = await crm({ run: c?.run ?? null, status: c?.status ?? null, why: c?.gone || c?.why ? c.why : null, got: c?.got ?? false, segs, left: c ? c.waiting + 0 : 0, lost: c?.lost ?? 0, health })
    bad = 0; for (const s of segs) c.out.delete(s.id)
    wait = Math.min(30, Math.max(2, o.wait ?? 10))
    if (c?.status === 'done') { await sub.unsubscribe().catch(() => {}); await post('/clear', {}).catch(() => {}); wipe(); cur = null; wait = 2 }
    else if (o.cmd === 'leave' && c?.run === o.run) await leave(o.discard)
    else if (o.cmd === 'join' && !c) await join(o)
    else if (o.cmd === 'check' && !c) await check()
  } catch (e) { if (bad++ % 20 === 0) say('no answer:', e.message); wait = Math.min(30, 3 * bad) } // words wait in memory until the CRM answers
  await sleep(wait * 1000)
}
