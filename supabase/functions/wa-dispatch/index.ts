// NaukriSala CRM WhatsApp sender (official WhatsApp Business Cloud API).
// Secrets live only in Supabase → Edge Functions → Secrets: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET.
// POST {}            → sends queued messages (max 1 per second)
// POST {action:"status"} → checks the connection, saves a masked number
// GET  ?hub.*        → Meta webhook verification;  POST from Meta → delivery receipts
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const TOKEN = Deno.env.get('WHATSAPP_TOKEN') ?? ''
const PHONE = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? ''
const VERIFY = Deno.env.get('WHATSAPP_VERIFY_TOKEN') ?? ''
const APP_SECRET = Deno.env.get('WHATSAPP_APP_SECRET') ?? ''
async function signed(raw: string, sig: string | null) {
  if (!APP_SECRET || !sig?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))
  return [...mac].map((x) => x.toString(16).padStart(2, '0')).join('') === sig.slice(7)
}
const GRAPH = Deno.env.get('WHATSAPP_GRAPH_URL') ?? 'https://graph.facebook.com/v21.0'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization, apikey' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'content-type': 'application/json' } })
const mask = (n: string) => n.replace(/^(\+?\d{2})\d+(\d{2})$/, '$1 ••••• •••$2')

async function status() {
  if (!TOKEN || !PHONE) { await db.rpc('wa_set_status', { p: { connected: false, reason: 'missing_secrets' } }); return { connected: false, reason: 'missing_secrets' } }
  const r = await fetch(`${GRAPH}/${PHONE}?fields=display_phone_number,verified_name,quality_rating`, { headers: { Authorization: `Bearer ${TOKEN}` } })
  const b = await r.json().catch(() => ({}))
  const s = r.ok ? { connected: true, number: mask(String(b.display_phone_number ?? '').replace(/\s/g, '')), name: b.verified_name ?? null, quality: b.quality_rating ?? null }
    : { connected: false, reason: 'error', error: String(b?.error?.message ?? r.status).slice(0, 200) }
  await db.rpc('wa_set_status', { p: s })
  return s
}

// Messages from leads (and messages sent by hand from the phone app) go to the CRM inbox.
// deno-lint-ignore no-explicit-any
function text(m: any) {
  const t = m[m.type] ?? {}
  const LABEL: Record<string, string> = { image: 'Photo', video: 'Video', audio: 'Voice message', document: 'File', sticker: 'Sticker', location: 'Location', contacts: 'Contact card' }
  if (m.type === 'text') return t.body
  if (m.type === 'button') return t.text
  if (m.type === 'interactive') return t.button_reply?.title ?? t.list_reply?.title ?? '[Reply]'
  return `[${LABEL[m.type] ?? 'Message type not supported here'}${t.filename ? ': ' + t.filename : ''}]${t.caption ? ' ' + t.caption : ''}`
}
// deno-lint-ignore no-explicit-any
async function receive(v: any) {
  const save = async (p: Record<string, unknown>) => { const { error } = await db.rpc('wa_incoming', { p }); if (error) throw new Error(error.message) }
  for (const m of v?.messages ?? []) {
    if (['reaction', 'system', 'unsupported', 'edit', 'revoke'].includes(m.type)) continue
    await save({ id: m.id, number: m.from, name: v.contacts?.find((c: { wa_id: string }) => c.wa_id === m.from)?.profile?.name, kind: m.type, text: text(m), ts: m.timestamp, ad_url: m.referral?.source_url })
  }
  for (const m of v?.message_echoes ?? []) if (!['reaction', 'system', 'unsupported', 'edit', 'revoke'].includes(m.type)) await save({ id: m.id, number: m.to, direction: 'out', kind: m.type, text: text(m), ts: m.timestamp })
  for (const s of v?.statuses ?? []) {
    await db.rpc('wa_status_update', { p_provider_id: s.id, p_status: s.status })
    await db.rpc('wa_chat_status', { p_provider_id: s.id, p_status: s.status, p_error: s.errors?.[0]?.title ?? null })
  }
}
async function sendChats() {
  if (!TOKEN || !PHONE) return 0
  const { data } = await db.rpc('wa_chat_claim', { p_limit: 20 }); let n = 0
  for (const m of data ?? []) {
    try {
      const r = await fetch(`${GRAPH}/${PHONE}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: String(m.mobile).replace(/\D/g, ''), type: 'text', text: { body: m.body, preview_url: true } }) })
      const b = await r.json().catch(() => ({}))
      await db.rpc('wa_chat_report', { p_id: m.id, p_ok: r.ok, p_provider_id: b?.messages?.[0]?.id ?? null, p_error: r.ok ? null : String(b?.error?.message ?? `HTTP ${r.status}`) }); if (r.ok) n++
    } catch (e) { await db.rpc('wa_chat_report', { p_id: m.id, p_ok: false, p_error: String(e).slice(0, 200) }) }
  }
  return n
}

async function send() {
  if (!TOKEN || !PHONE) return { sent: 0, reason: 'not connected' }
  const { data: batch, error } = await db.rpc('wa_claim', { p_limit: 20 })
  if (error) return { error: error.message }
  let sent = 0
  for (const m of batch ?? []) {
    const to = String(m.number).replace(/\D/g, '')
    const body = m.template
      ? { messaging_product: 'whatsapp', to, type: 'template', template: { name: m.template, language: { code: 'en' }, components: [{ type: 'body', parameters: (m.params ?? []).map((t: string) => ({ type: 'text', text: String(t).slice(0, 900) })) }] } }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: m.body, preview_url: true } }
    try {
      const r = await fetch(`${GRAPH}/${PHONE}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const b = await r.json().catch(() => ({}))
      if (r.ok) { sent++; await db.rpc('wa_report', { p_id: m.id, p_ok: true, p_provider_id: b?.messages?.[0]?.id ?? null }) }
      else await db.rpc('wa_report', { p_id: m.id, p_ok: false, p_error: String(b?.error?.message ?? `HTTP ${r.status}`) })
    } catch (e) { await db.rpc('wa_report', { p_id: m.id, p_ok: false, p_error: String(e).slice(0, 300) }) }
    await new Promise((res) => setTimeout(res, 1000)) // 1 message per second
  }
  return { sent, claimed: batch?.length ?? 0 }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  const url = new URL(req.url)
  if (req.method === 'GET') {
    if (url.searchParams.get('hub.mode') === 'subscribe' && VERIFY && url.searchParams.get('hub.verify_token') === VERIFY) return new Response(url.searchParams.get('hub.challenge') ?? '')
    return json({ ok: true })
  }
  const raw = await req.text()
  let b: any = {}; try { b = JSON.parse(raw || '{}') } catch { /* empty */ }
  if (b?.object === 'whatsapp_business_account') { // messages and delivery receipts from Meta, accepted only with a valid signature
    if (!(await signed(raw, req.headers.get('x-hub-signature-256')))) return json({ ok: false }, 401)
    try { for (const e of b.entry ?? []) for (const c of e.changes ?? []) if (['messages', 'smb_message_echoes'].includes(c.field) && (!PHONE || c.value?.metadata?.phone_number_id === PHONE)) await receive(c.value) }
    catch (e) { console.error('receive', String(e)); return json({ ok: false }, 500) } // Meta sends it again; repeats are ignored
    return json({ ok: true })
  }
  if (b?.action === 'status') return json(await status())
  const chats = await sendChats()
  return json({ ...(await send()), chats })
})
