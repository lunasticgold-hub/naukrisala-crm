// WhatsApp inbox: the real sender function with a fake Meta, against the local database. Run after tests/workspace.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: U, NEXT_PUBLIC_SUPABASE_ANON_KEY: A } = process.env
if (!/localhost|127\.0\.0\.1/.test(U)) throw new Error('Refusing to run on a live project.')
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
let failed = 0, n = 0; const check = (t, ok, i = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${t}${ok ? '' : ' -> ' + JSON.stringify(i)?.slice(0, 400)}`) }
const as = async (e) => { const c = createClient(U, A, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw error; return c }
const L = (u) => `${u}@login.naukrisala-crm.in`
const admin = await as('founder@test.naukrisala.in'), aq = await as(L('aq')), div = await as(L('divyanka')), anon = createClient(U, A, { auth: { persistSession: false } })
sql(`delete from wa_chats; delete from leads where mobile like '+9198111000%'; update app_settings set value='{"connected":false}' where key='whatsapp_status'; update app_settings set value='false' where key='auto_assign'`)

const sent = []; let failNext = false
const meta = createServer((q, r) => { let b = ''; q.on('data', (x) => (b += x)); q.on('end', () => { if (q.method === 'GET') return r.end(JSON.stringify({ display_phone_number: '+91 81206 94235', verified_name: 'NaukriSala' })); if (failNext) { failNext = false; r.statusCode = 400; return r.end('{"error":{"message":"Bad number"}}') } sent.push({ auth: q.headers.authorization, ...JSON.parse(b) }); r.end(JSON.stringify({ messages: [{ id: 'out.' + sent.length }] })) }) }).listen(4011)
const SRV = { WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: 'PH1', WHATSAPP_VERIFY_TOKEN: 'vt', WHATSAPP_APP_SECRET: 'sec', WHATSAPP_GRAPH_URL: 'http://127.0.0.1:4011' }
const lit = (v) => (v === null || v === undefined ? 'null' : typeof v === 'object' ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb` : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`)
globalThis.__client = () => ({ rpc: async (f, a = {}) => { try { const o = sql(`select coalesce(json_agg(x), '[]') from public.${f}(${Object.entries(a).map(([k, v]) => `${k} => ${lit(v)}`).join(',')}) x`); return { data: JSON.parse(o) } } catch (e) { return { error: { message: String(e.stderr ?? e) } } } } })
let handler; globalThis.Deno = { env: { get: (k) => SRV[k] ?? 'x' }, serve: (h) => (handler = h) }
const src = readFileSync('supabase/functions/wa-dispatch/index.ts', 'utf8').replace(/^import .*$/m, 'const createClient = globalThis.__client as any')
writeFileSync('/tmp/wa-fn.mts', src); await import('/tmp/wa-fn.mts')
const post = async (value, field = 'messages', secret = 'sec') => { const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field, value: { metadata: { phone_number_id: 'PH1' }, ...value } }] }] }); return (await handler(new Request('http://x/', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex') } }))).status }
const now = () => String(Math.floor(Date.now() / 1000))
const msg = (id, from, name, body, extra = {}) => ({ contacts: [{ wa_id: from, profile: { name } }], messages: [{ id, from, timestamp: now(), type: 'text', text: { body }, ...extra }] })

check('Meta check of the address works only with the right word', (await (await handler(new Request('http://x/?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=77'))).text()) === '77' && (await (await handler(new Request('http://x/?hub.mode=subscribe&hub.verify_token=no&hub.challenge=77'))).text()) !== '77')
check('A fake message (wrong signature) is refused', (await post(msg('f1', '919811100001', 'Fake', 'hi'), 'messages', 'wrong')) === 401 && sql(`select count(*) from wa_chats`) === '0')
check('New message accepted', (await post(msg('m1', '919811100001', "Riya D'Souza", 'Hi, what is the fee?'))) === 200)
check('It becomes a lead with source WhatsApp', sql(`select full_name||'|'||source||'|'||stage from leads where mobile='+919811100001'`) === "Riya D'Souza|WhatsApp|new")
await post(msg('m1', '919811100001', 'Riya', 'Hi, what is the fee?')); check('Same message twice is saved once', sql(`select count(*) from wa_chats`) === '1')
await post(msg('m2', '919811100001', 'Riya', 'x', { type: 'image', image: { caption: 'my degree' } })); check('Second message joins the same lead; photo is labelled', sql(`select count(*) from leads where mobile='+919811100001'`) === '1' && sql(`select body from wa_chats where provider_id='m2'`) === '[Photo] my degree')
check('Admin is told once, not for every message', sql(`select count(*) from notifications n join users u on u.id=n.user_id where u.role='admin' and n.link='/whatsapp?chat=919811100001'`) === '1')
let r = await admin.rpc('wa_reply', { p_mobile: '+919811100001', p_text: 'Hello' }); check('No reply before the number is connected', /not connected/.test(r.error?.message), r)
await handler(new Request('http://x/', { method: 'POST', body: '{"action":"status"}' })); r = await admin.rpc('wa_inbox_state'); check('Connection check turns the inbox on', r.data?.connected === true && r.data.waiting === 1, r)
r = await aq.rpc('wa_threads'); check('Caller cannot see a chat of a lead that is not theirs', r.data?.length === 0, r)
r = await aq.rpc('wa_reply', { p_mobile: '+919811100001', p_text: 'x' }); check('... and cannot reply', !!r.error)
sql(`update leads set owner_id=(select id from users where email like 'aq@%'), stage='assigned' where mobile='+919811100001'`)
r = await aq.rpc('wa_threads'); check('Owner sees the chat', r.data?.length === 1 && r.data[0].waiting)
r = await div.rpc('wa_threads'); const d2 = await div.from('wa_chats').select('id'); check('Member outside Calling sees nothing', !r.data?.length && !d2.data?.length, [r, d2])
r = await anon.rpc('wa_threads'); const an = await anon.from('wa_chats').select('id'), inc = await admin.rpc('wa_incoming', { p: {} }); check('No login: nothing. Nobody can fake an incoming message from the app', !!r.error && !!an.error && !!inc.error)
r = await aq.rpc('wa_reply', { p_mobile: '+919811100001', p_text: 'Hello Riya, you pay ₹15,000 to start.' }); check('Owner replies', !r.error, r)
await handler(new Request('http://x/', { method: 'POST', body: '{}' })); await handler(new Request('http://x/', { method: 'POST', body: '{}' }))
check('Reply goes to Meta exactly once', sent.length === 1 && sent[0].to === '919811100001' && sent[0].text.body.includes('₹15,000') && sent[0].auth === 'Bearer tok', sent)
check('Chat is no longer waiting; reply is on the lead timeline', sql(`select count(*) from wa_chats where direction='in' and not done`) === '0' && sql(`select count(*) from activities where kind='whatsapp' and summary like 'WhatsApp reply: Hello Riya%'`) === '1')
await post({ statuses: [{ id: 'out.1', status: 'read' }] }); await post({ statuses: [{ id: 'out.1', status: 'delivered' }] }); check('Read tick stays read', sql(`select status from wa_chats where provider_id='out.1'`) === 'read')
failNext = true; await aq.rpc('wa_reply', { p_mobile: '+919811100001', p_text: 'Second' }); await handler(new Request('http://x/', { method: 'POST', body: '{}' })); check('A failed reply shows the reason', sql(`select status||error from wa_chats where body='Second'`) === 'failedBad number')
await post(msg('m3', '919811100001', 'Riya', 'ok')); await post({ message_echoes: [{ id: 'e1', from: '918120694235', to: '919811100001', timestamp: now(), type: 'text', text: { body: 'From phone' } }] }, 'smb_message_echoes')
check('A reply from the phone app shows in the CRM and closes the wait', sql(`select direction||sender_name from wa_chats where provider_id='e1'`) === 'outWhatsApp app' && sql(`select count(*) from wa_chats where direction='in' and not done`) === '0')
sql(`update wa_chats set created_at = now() - interval '25 hours' where direction='in'`); r = await aq.rpc('wa_reply', { p_mobile: '+919811100001', p_text: 'late' }); check('After 24 hours the CRM explains why it cannot reply', /24 hours/.test(r.error?.message), r)
await post(msg('m4', '447700900123', 'UK person', 'hello')); check('Foreign number: chat for Admin, no broken lead', sql(`select count(*) from wa_chats where mobile='+447700900123'`) === '1' && sql(`select count(*) from leads where full_name='UK person'`) === '0')
const id = sql(`select id from leads where mobile='+919811100001'`); r = await admin.rpc('trash_delete', { p_kind: 'lead', p_ids: [id] }); if (r.error) console.log(r.error)
const t = sql(`select id from trash_items where entity_id='${id}'`); r = await admin.rpc('trash_restore', { p_ids: [t] }); check('Deleted and restored lead keeps its chat', !r.error && Number(sql(`select count(*) from wa_chats where mobile='+919811100001'`)) > 4, r)
await admin.rpc('trash_delete', { p_kind: 'lead', p_ids: [id] }); r = await admin.rpc('trash_purge', { p_ids: [sql(`select id from trash_items where entity_id='${id}'`)], p_confirm: 'DELETE' }); check('Deleted forever removes the chat', !r.error && sql(`select count(*) from wa_chats where mobile='+919811100001'`) === '0', r)
const who = sql(`select string_agg(distinct coalesce((select string_agg(department_id, ',') from user_departments where user_id = u.id), 'none'), ';') from users u where u.id = app.next_caller()`); check('Rotation picks only Calling members', /calling|none/.test(who), who)
sql(`update app_settings set value='true' where key='auto_assign'`); await post(msg('m5', '919811100005', '', 'hey')); check('With sharing on: given to a caller, and Admin is told', sql(`select stage||'|'||full_name from leads where mobile='+919811100005'`) === 'assigned|WhatsApp 0005' && sql(`select count(*) from notifications n join users u on u.id=n.user_id where u.role='admin' and n.title='New lead: WhatsApp 0005'`) === '1')
sql(`update app_settings set value='false' where key='auto_assign'`)
console.log(`${n - failed} of ${n} passed`); meta.close(); process.exit(failed ? 1 : 0)
