// Runs the real receiving function (supabase/functions/wa-intake) in Node against the local database, with a made-up Meta. `node tests/wa-harness.mts serve` = same, over HTTP for browser tests.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: U, NEXT_PUBLIC_SUPABASE_ANON_KEY: A } = process.env as Record<string, string>
if (!/localhost|127\.0\.0\.1/.test(U)) throw new Error('Refusing to run on a live project.')
export const sql = (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
export const SRV: Record<string, string> = { META_APP_ID: '111', META_CONFIG_ID: '222', META_APP_SECRET: 'sec', WHATSAPP_WEBHOOK_KEY: 'k'.repeat(30), SUPABASE_URL: U, SUPABASE_ANON_KEY: A, SUPABASE_SERVICE_ROLE_KEY: 'x' }
const lit = (v: unknown) => (v === null || v === undefined ? 'null' : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
export const calls: string[] = []; export const breakRpc = new Set<string>()
const G = globalThis as any
G.__client = (_u: string, _k: string, o: any) => o?.global?.headers ? createClient(U, A, o) : ({ rpc: async (f: string, a = {}) => { calls.push(f); if (breakRpc.has(f)) return { data: null, error: { code: 'XX000', message: 'broken' } }
  try { return { data: JSON.parse(sql(`select coalesce(json_agg(x), '[]') from public.${f}(${Object.entries(a).map(([k, v]) => `${k} => ${lit(v)}`).join(',')}) x`))[0], error: null } } catch (e: any) { const m = String(e.stderr).match(/ERROR:\s+(.*)/)?.[1] ?? 'x'; return { data: null, error: { code: 'P0001', message: m } } } } })

/** Meta, made up. Change `meta` to act out a case. */
export const meta = { number: '+91 81206 94235', biz: true, scopes: ['whatsapp_business_management', 'whatsapp_business_messaging'], waba: '700700', app: '111', subscribed: false, code: 'good', down: false, tokenBad: false, hook: '' }
export const asked: { method: string; path: string; body: string; auth: string }[] = []
const real = globalThis.fetch; let handler: (r: Request) => Promise<Response>
G.Deno = { env: { get: (k: string) => SRV[k] }, serve: (h: typeof handler) => (handler = h) }
const R = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s }), bad = (code: number, s = 400) => R({ error: { code, message: 'secret detail' } }, s)
G.fetch = async (u: any, o: any = {}) => {
  const url = new URL(typeof u === 'string' ? u : u.url ?? String(u)); if (url.hostname !== 'graph.facebook.com') return real(u, o)
  const m = o.method ?? 'GET', path = url.pathname.replace(/^\/v[\d.]+/, ''), auth = o.headers?.Authorization ?? ''; asked.push({ method: m, path, body: String(o.body ?? ''), auth })
  if (meta.down) throw new Error('network'); if (meta.tokenBad && auth === 'Bearer biz-token') return bad(190, 401)
  if (path === '/oauth/access_token') return url.searchParams.get('code') === meta.code && url.searchParams.get('client_secret') === 'sec' ? R({ access_token: 'biz-token' }) : bad(100)
  if (path === '/debug_token') return R({ data: { is_valid: true, app_id: meta.app, scopes: meta.scopes, granular_scopes: meta.scopes.map((scope) => ({ scope, target_ids: ['700700'] })) } })
  if (path === `/${meta.waba}/phone_numbers`) return R({ data: [{ id: 'PH1', display_phone_number: meta.number, verified_name: 'NaukriSala', is_on_biz_app: meta.biz, platform_type: 'CLOUD_API' }] })
  if (path === '/111/subscriptions') { const p = new URLSearchParams(o.body); const r = await handler(new Request(`http://x/?hub.mode=subscribe&hub.challenge=42&hub.verify_token=${p.get('verify_token')}`)); meta.hook = await r.text(); return meta.hook === '42' ? R({ success: true }) : bad(2200) }
  if (path === `/${meta.waba}/subscribed_apps`) { if (m === 'POST') meta.subscribed = true; if (m === 'DELETE') meta.subscribed = false; return R(m === 'GET' ? { data: meta.subscribed ? [{ whatsapp_business_api_data: { id: '111' } }] : [] } : { success: true }) }
  if (path === '/PH1') return R({ display_phone_number: meta.number, is_on_biz_app: meta.biz, platform_type: 'CLOUD_API' })
  return bad(100)
}
writeFileSync('/tmp/classify.ts', readFileSync('supabase/functions/wa-intake/classify.ts')); writeFileSync('/tmp/wa-fn.mts', readFileSync('supabase/functions/wa-intake/index.ts', 'utf8').replace(/^import \{ createClient.*$/m, 'const createClient = (globalThis as any).__client'))
await import('/tmp/wa-fn.mts?' + Date.now())
export const fn = (r: Request) => handler(r)
export const sign = (raw: string, s = 'sec') => ({ 'x-hub-signature-256': 'sha256=' + createHmac('sha256', s).update(raw).digest('hex') })
export const post = async (value: object, field = 'messages', head?: Record<string, string>, o: { waba?: string; phone?: string; number?: string } = {}) => {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: o.waba ?? '700700', changes: [{ field, value: { metadata: { phone_number_id: o.phone ?? 'PH1', display_phone_number: o.number ?? '918120694235' }, ...value } }] }] })
  return (await handler(new Request('http://x/', { method: 'POST', body: raw, headers: head ?? sign(raw) }))).status
}
let k = 0; export const msg = (from: string, name: string, body: string, x: object = {}, id = 'm' + process.pid + '-' + ++k) => ({ contacts: [{ wa_id: from, profile: { name } }], messages: [{ id, from, timestamp: String(Math.floor(Date.now() / 1000) - 60 + k), type: 'text', text: { body }, ...x }] })
export const as = async (e: string) => { const c = createClient(U, A, { auth: { persistSession: false } }); const { data, error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw error; return Object.assign(c, { token: data.session!.access_token }) }
/** An already connected number, for tests that start after the setup. */
export const connected = (mode = 'auto', state = 'connected') => sql(`update app.wa_connection set state='${state}', via='meta', waba_id='700700', phone_number_id='PH1', onboarded_at=now()-interval '1 day', first_event_at=${state === 'connected' ? 'now()' : 'null'}, lead_mode='${mode}', paused=false, error_code=null where id=1`)

if (process.argv[2] === 'serve') createServer(async (q, s) => {
  const raw = await new Promise<string>((ok) => { let d = ''; q.on('data', (x) => (d += x)); q.on('end', () => ok(d)) })
  if (q.url === '/_meta') { Object.assign(meta, JSON.parse(raw || '{}').meta ?? {}); Object.assign(SRV, JSON.parse(raw || '{}').env ?? {}); s.end('ok'); return }
  if (q.url === '/_msg') { const { from, name, body, kind } = JSON.parse(raw); s.end(String(await post(msg(from, name, body, kind ? { type: kind, [kind]: {} } : {})))); return }
  if (q.url === '/_break') { const f = JSON.parse(raw); breakRpc.clear(); f.forEach((x: string) => breakRpc.add(x)); s.end('ok'); return }
  const r = await handler(new Request('http://x' + q.url, { method: q.method, headers: q.headers as never, body: q.method === 'POST' ? raw : undefined })); s.writeHead(r.status, { 'content-type': 'application/json' }); s.end(await r.text())
}).listen(4020, () => console.log('wa-intake on 4020'))
