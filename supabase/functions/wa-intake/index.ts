// NaukriSala CRM: official WhatsApp connection for +91 81206 94235. RECEIVE ONLY. This file has no code that sends a message.
// Admin actions (with the Admin's own login): setup, finish, partner, check, disconnect.  Meta or a partner: webhook events.
// Names only, values are typed by the owner in Supabase → Edge Functions → Secrets: META_APP_ID, META_CONFIG_ID, META_APP_SECRET. Partner that cannot sign: WHATSAPP_WEBHOOK_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { classify } from './classify.ts' // same file as src/lib/wa-classify.ts

const env = (k: string) => Deno.env.get(k) ?? ''
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const G = 'https://graph.facebook.com/v25.0'
const FIELDS = 'messages,smb_message_echoes,account_update' // never "history": old chats are not imported
const NEED = ['whatsapp_business_management', 'whatsapp_business_messaging']
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const enc = new TextEncoder(), hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
const same = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0); return d === 0 }
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')
async function hmac(text: string) { const k = await crypto.subtle.importKey('raw', enc.encode(env('META_APP_SECRET')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return hex(await crypto.subtle.sign('HMAC', k, enc.encode(text))) }

// The business token is stored encrypted. The key comes from the app secret, which is not in the database.
const key = async () => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode('wa-token:' + env('META_APP_SECRET'))), 'AES-GCM', false, ['encrypt', 'decrypt'])
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)), un = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
async function seal(t: string) { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64(iv) + '.' + b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), enc.encode(t)))) }
async function open(s: string) { const [iv, d] = s.split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(iv) }, await key(), un(d))) }

class Stop extends Error { code: string; extra: Record<string, unknown>; constructor(code: string, extra: Record<string, unknown> = {}) { super(code); this.code = code; this.extra = extra } }
// deno-lint-ignore no-explicit-any
async function graph(path: string, token: string, o: { method?: string; body?: Record<string, string> } = {}, onFail = 'meta_error'): Promise<any> {
  let r: Response
  try { r = await fetch(G + path, { method: o.method ?? 'GET', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(o.body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: o.body && new URLSearchParams(o.body).toString(), signal: AbortSignal.timeout(12000) }) }
  catch { throw new Stop('meta_unreachable') }
  const b = await r.json().catch(() => ({}))
  if (r.ok) return b
  const c = Number(b?.error?.code ?? 0) // only the number is kept: Meta's text can name people or accounts
  if (r.status >= 500 || [1, 2, 4, 17, 80007].includes(c)) throw new Stop('meta_unreachable')
  throw new Stop(c === 190 ? 'login_expired' : [3, 10, 200].includes(c) ? 'permission_missing' : onFail, { meta: c })
}
const ready = () => ['META_APP_ID', 'META_CONFIG_ID', 'META_APP_SECRET'].filter((k) => !env(k))
const partnerReady = () => env('WHATSAPP_WEBHOOK_KEY').length >= 24
const hookUrl = () => `${env('SUPABASE_URL')}/functions/v1/wa-intake`
const verifyWord = () => hmac('webhook-verify')

// ---------- Setup ----------
async function finish(code: string, waba: string) {
  if (!code) throw new Stop('code_missing')
  if (!/^\d{5,25}$/.test(waba)) throw new Stop('not_finished')
  const app = env('META_APP_ID'), appToken = `${app}|${env('META_APP_SECRET')}`
  const t = await graph(`/oauth/access_token?${new URLSearchParams({ client_id: app, client_secret: env('META_APP_SECRET'), code })}`, '', {}, 'code_failed')
  const token = String(t.access_token ?? ''); if (!token) throw new Stop('code_failed')
  // What the browser says is not trusted. Meta must confirm: our app, both permissions, this account.
  const { data: d } = await graph(`/debug_token?input_token=${encodeURIComponent(token)}`, appToken)
  if (!d?.is_valid || String(d.app_id) !== app) throw new Stop('code_failed')
  if (NEED.some((s) => !(d.scopes ?? []).includes(s))) throw new Stop('permission_missing')
  // deno-lint-ignore no-explicit-any
  if ((d.granular_scopes ?? []).some((g: any) => NEED.includes(g.scope) && g.target_ids && !g.target_ids.map(String).includes(waba))) throw new Stop('permission_missing')
  const { data: c } = await db.rpc('wa_conn_secret')
  const { data: list } = await graph(`/${waba}/phone_numbers?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type&limit=50`, token)
  // deno-lint-ignore no-explicit-any
  const mine = (list ?? []).find((p: any) => digits(p.display_phone_number) === digits(c.number))
  if (!mine) throw new Stop('wrong_number', { got: list?.[0] ? '•••• ' + digits(list[0].display_phone_number).slice(-3) : null })
  if (mine.is_on_biz_app !== true) throw new Stop('not_business_app') // never "register" the number: that would take it off the phone
  await graph(`/${app}/subscriptions`, appToken, { method: 'POST', body: { object: 'whatsapp_business_account', callback_url: hookUrl(), verify_token: await verifyWord(), fields: FIELDS } }, 'subscribe_failed')
  await graph(`/${waba}/subscribed_apps`, token, { method: 'POST' }, 'subscribe_failed')
  if (!(await listening(waba, token))) throw new Stop('subscribe_failed')
  return { via: 'meta', waba, phone_id: String(mine.id), number: '+' + digits(mine.display_phone_number), name: mine.verified_name ?? null, token_enc: await seal(token) }
}
async function listening(waba: string, token: string) {
  const { data } = await graph(`/${waba}/subscribed_apps`, token)
  // deno-lint-ignore no-explicit-any
  return (data ?? []).some((x: any) => String(x.whatsapp_business_api_data?.id ?? x.id) === env('META_APP_ID'))
}
async function check() {
  const { data: c } = await db.rpc('wa_conn_secret')
  if (c.state === 'not_connected') return { ok: false, code: 'not_connected' }
  if (c.via === 'partner') { const code = partnerReady() ? null : 'partner_key_missing'; await db.rpc('wa_conn_health', { p_code: code, p_checked: true }); return { ok: !code, code, partner: true } }
  try {
    let token: string; try { token = await open(c.token_enc) } catch { throw new Stop('login_expired') }
    const p = await graph(`/${c.phone_id}?fields=display_phone_number,is_on_biz_app,platform_type`, token)
    if (digits(p.display_phone_number) !== digits(c.number)) throw new Stop('wrong_number')
    if (p.is_on_biz_app === false) throw new Stop('not_business_app')
    if (!(await listening(c.waba, token))) { await graph(`/${c.waba}/subscribed_apps`, token, { method: 'POST' }, 'subscribe_failed'); if (!(await listening(c.waba, token))) throw new Stop('subscribe_failed') }
    await db.rpc('wa_conn_health', { p_code: null, p_checked: true }); return { ok: true }
  } catch (e) {
    const code = e instanceof Stop ? e.code : 'meta_unreachable'
    if (code !== 'meta_unreachable') await db.rpc('wa_conn_health', { p_code: code, p_checked: true }) // Meta not answering is not a broken connection
    return { ok: false, code }
  }
}
async function admin(req: Request, b: Record<string, string>) {
  const auth = req.headers.get('authorization') ?? ''; if (!/^Bearer .{20,}/.test(auth)) return json({ ok: false, code: 'no_access' }, 401)
  const me = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false }, global: { headers: { Authorization: auth } } })
  if ((await me.rpc('wa_connect_admin')).error) return json({ ok: false, code: 'no_access' }, 403)
  if (b.action === 'setup') return json({ ok: true, missing: ready(), partner: partnerReady(), app_id: ready().length ? null : env('META_APP_ID'), config_id: ready().length ? null : env('META_CONFIG_ID') })
  if (b.action === 'check') return json(await check())
  if (b.action === 'disconnect') {
    const { data: c } = await db.rpc('wa_conn_secret'); let clean = c.via !== 'meta'
    if (c.via === 'meta') try { await graph(`/${c.waba}/subscribed_apps`, await open(c.token_enc), { method: 'DELETE' }); clean = true } catch { /* the owner is told to finish on the phone */ }
    const { data: u } = await me.auth.getUser(auth.slice(7)); await db.rpc('wa_conn_remove', { p_admin: u?.user?.id ?? null }); return json({ ok: true, clean })
  }
  if (b.action === 'finish' || b.action === 'partner') {
    const { error } = await me.rpc('wa_connect_use', { p_id: b.attempt }); if (error) return json({ ok: false, code: ['expired', 'used', 'not_yours'].includes(error.message) ? error.message : 'used' })
    try {
      if (b.action === 'partner' && !partnerReady()) throw new Stop('partner_key_missing')
      if (b.action === 'finish' && ready().length) throw new Stop('not_configured')
      const v = b.action === 'partner' ? { via: 'partner' } : await finish(String(b.code ?? ''), String(b.waba ?? ''))
      const { error: e } = await db.rpc('wa_conn_save', { p: { ...v, attempt: b.attempt } }); if (e) throw new Stop(e.message === 'wrong_number' ? 'wrong_number' : 'save_failed')
      return json({ ok: true })
    } catch (e) {
      const s = e instanceof Stop ? e : new Stop('save_failed'); console.error('setup', s.code, s.extra.meta ?? '')
      await me.rpc('wa_connect_end', { p_id: b.attempt, p_reason: s.code }); return json({ ok: false, code: s.code, got: s.extra.got ?? null })
    }
  }
  return json({ ok: false, code: 'unknown' }, 400)
}

// ---------- Live events ----------
// deno-lint-ignore no-explicit-any
function text(m: any) {
  const t = m[m.type] ?? {}
  const LABEL: Record<string, string> = { image: 'Photo', video: 'Video', audio: 'Voice message', document: 'File', sticker: 'Sticker', location: 'Location', contacts: 'Contact card' }
  if (m.type === 'text') return t.body
  if (m.type === 'button') return t.text
  if (m.type === 'interactive') return t.button_reply?.title ?? t.list_reply?.title ?? '[Reply]'
  return `[${LABEL[m.type] ?? 'Message type not supported here'}${t.filename ? ': ' + t.filename : ''}]${t.caption ? ' ' + t.caption : ''}`
}
const SKIP = ['reaction', 'system', 'unsupported', 'edit', 'revoke']
// deno-lint-ignore no-explicit-any
async function receive(v: any) {
  const save = async (p: Record<string, unknown>) => {
    const { data, error } = await db.rpc('wa_incoming', { p }); if (error) throw new Error('store ' + error.code) // not stored: Meta sends it again
    if (!data?.conv || data.upto <= data.done_upto) return
    try { // stored already. If sorting fails, staff see the message as "Classification pending"
      const { error: e } = await db.rpc('wa_classified', { p_conv: data.conv, p_result: classify(data.messages, { enrolled: data.enrolled, courses: data.courses }), p_upto: data.upto }); if (e) throw new Error(e.code)
    } catch (e) { console.error('sorting', e instanceof Error ? e.message.slice(0, 20) : '') }
  }
  for (const m of v?.messages ?? []) {
    if (SKIP.includes(m.type) || m.group_id) continue
    const id = m.from_user_id ?? null, who = v.contacts?.find((c: { wa_id?: string; user_id?: string }) => (m.from && c.wa_id === m.from) || (id && c.user_id === id))
    await save({ id: m.id, number: m.from, sender_id: id, name: who?.profile?.name, kind: m.type, text: text(m), ts: m.timestamp })
  }
  for (const m of v?.message_echoes ?? []) if (!SKIP.includes(m.type)) await save({ id: m.id, number: m.to, sender_id: m.to_user_id, direction: 'out', kind: m.type, text: text(m), ts: m.timestamp })
}
const LOST = ['PARTNER_REMOVED', 'PARTNER_APP_UNINSTALLED', 'ACCOUNT_DELETED', 'ACCOUNT_OFFBOARDED']
// deno-lint-ignore no-explicit-any
async function event(entry: any, c: any) {
  if (c.field === 'account_update') { // the owner disconnected on the phone, the phone was unused too long, Meta limited the account
    const { data: s } = await db.rpc('wa_conn_secret'); if (!s.waba || ![String(entry.id), String(c.value?.waba_info?.waba_id ?? '')].includes(String(s.waba))) return
    const e = String(c.value?.event ?? '')
    if (LOST.includes(e)) await db.rpc('wa_conn_health', { p_code: c.value?.disconnection_info?.reason === 'PRIMARY_INACTIVITY' ? 'phone_inactive' : 'removed_on_phone', p_checked: false })
    else if (e === 'ACCOUNT_RECONNECTED') await db.rpc('wa_conn_health', { p_code: null, p_checked: false })
    else if (['ACCOUNT_RESTRICTION', 'DISABLED_UPDATE'].includes(e)) await db.rpc('wa_conn_health', { p_code: 'restricted', p_checked: false })
    return
  }
  if (!['messages', 'smb_message_echoes'].includes(c.field)) return // "history" would land here too and is ignored
  const m = c.value?.metadata ?? {}, { data: g, error } = await db.rpc('wa_gate', { p_waba: String(entry.id ?? ''), p_phone_id: String(m.phone_number_id ?? ''), p_number: String(m.display_phone_number ?? '') })
  if (error) throw new Error('gate ' + error.code)
  if (g === 'ok') await receive(c.value)
}

Deno.serve(async (req) => {
  const url = new URL(req.url)
  if (req.method === 'GET') {
    const w = url.searchParams.get('hub.verify_token') ?? ''
    if (url.searchParams.get('hub.mode') === 'subscribe' && env('META_APP_SECRET') && same(w, await verifyWord())) return new Response(url.searchParams.get('hub.challenge') ?? '', { headers: { 'content-type': 'text/plain' } })
    return json({ ok: true })
  }
  if (req.method !== 'POST') return json({ ok: false }, 405)
  const raw = await req.text(); if (raw.length > 3_000_000) return json({ ok: false }, 413)
  // deno-lint-ignore no-explicit-any
  let b: any = {}; try { b = JSON.parse(raw || '{}') } catch { return json({ ok: false }, 400) }
  if (b?.object === 'whatsapp_business_account') {
    const sig = req.headers.get('x-hub-signature-256') ?? '', k = req.headers.get('x-crm-key') ?? ''
    const okMeta = env('META_APP_SECRET') !== '' && sig.startsWith('sha256=') && same(await hmac(raw), sig.slice(7)), okPartner = partnerReady() && same(k, env('WHATSAPP_WEBHOOK_KEY'))
    if (!okMeta && !okPartner) return json({ ok: false }, 401)
    try { for (const e of b.entry ?? []) for (const c of e.changes ?? []) await event(e, c) }
    catch (e) { console.error('receive', e instanceof Error ? e.message.slice(0, 30) : ''); return json({ ok: false }, 500) } // sent again by Meta; repeats are ignored
    return json({ ok: true })
  }
  return admin(req, b)
})
