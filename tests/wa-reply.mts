// Manual WhatsApp reply: recipient, link, templates and activity record. Local database only. Run after tests/workspace.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: U, NEXT_PUBLIC_SUPABASE_ANON_KEY: A } = process.env as Record<string, string>
if (!/localhost|127\.0\.0\.1/.test(U)) throw new Error('Refusing to run on a live project.')
const phone = readFileSync('src/lib/format.ts', 'utf8').match(/export function parsePhone[\s\S]*?\n}/)![0]
writeFileSync('/tmp/wa-reply-lib.mts', phone + '\n' + readFileSync('src/lib/wa-reply.ts', 'utf8').replace(/^import .*$/gm, '').replace(/Pick<Lead, [^>]*>/g, 'any'))
const { recipient, replyLink, missing, fillReply, MAX_LINK } = await import('/tmp/wa-reply-lib.mts' as string)
let failed = 0, n = 0; const check = (t: string, ok: unknown, i: unknown = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${t}${ok ? '' : ' -> ' + JSON.stringify(i)?.slice(0, 400)}`) }
const sql = (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()

for (const v of ['+919876543210', '9876543210', '09876543210', '919876543210', '98765 43210', '+91-98765-43210']) check(`Number ${v} resolves`, recipient({ whatsapp: v, mobile: '' }).digits === '919876543210', recipient({ whatsapp: v, mobile: '' }))
for (const v of ['12345', '5876543210', '98765432101', '+447700900123', '9876543210 / 9876543211', 'abc', '+918120694235']) check(`Number ${v} is blocked with a reason`, !recipient({ whatsapp: v, mobile: '9876543210' }).ok && recipient({ whatsapp: v, mobile: '9876543210' }).why)
check('No number is blocked', !recipient({ whatsapp: null, mobile: '' }).ok); check('No WhatsApp number: mobile is used', recipient({ whatsapp: null, mobile: '+919876543210' }).ok)
for (const t of ['Line one\nLine two\n\nThree', 'नमस्ते जी, कैसे हैं?', '😊 👩🏽‍💻 🇮🇳', 'A&B=C?d#e%20+1 "x" \'y\' <z> \\ /', 'https://naukrisala.in/?a=1&b=2#fees', '₹15,000 – 100% & more', '&text=hack&phone=911111111111']) {
  const u = new URL(replyLink('919876543210', t)); check(`Text survives the link: ${JSON.stringify(t).slice(0, 40)}`, u.searchParams.get('text') === t && u.searchParams.get('phone') === '919876543210' && u.searchParams.size === 2 && u.origin === 'https://api.whatsapp.com', u.href) }
check('Half an emoji does not crash', replyLink('919876543210', 'x\ud83d').endsWith('x%EF%BF%BD')); check('500 Hindi letters are too long, 400 are not', replyLink('91', 'न'.repeat(500)).length > MAX_LINK && replyLink('91', 'न'.repeat(400)).length < MAX_LINK)
const L = { full_name: 'Riya Sharma', course: 'AML & KYC', demo_at: null as string | null, next_follow_up_at: '2027-01-08T05:30:00Z' }
check('Template fills from lead fields', fillReply('x', 'Hi {name}, {caller}: {course} on {date} at {time}', L, 'Tanisha R') === 'Hi Riya, Tanisha: AML & KYC on 8 January at 11:00 AM', fillReply('x', 'Hi {name}, {caller}: {course} on {date} at {time}', L, 'Tanisha R'))
check('A follow-up date is never shown as the demo date', missing(fillReply('demo_booked', 'Demo {date} {time}', L, 'T')).length === 2)
check('Missing course and payment link are reported', missing(fillReply('payment', '{course} {payment_link}', { ...L, course: null }, 'T')).map((x: { key: string }) => x.key).join() === '{course},{payment_link}')
check('Initial or auto-made name', fillReply('x', '{name}', { ...L, full_name: 'R. Karthick' }, 'T') === 'R. Karthick' && missing(fillReply('x', '{name}', { ...L, full_name: 'WhatsApp 1234' }, 'T')).length === 1)

const as = async (e: string) => { const c = createClient(U, A, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw error; return c }
const D = '@login.naukrisala-crm.in', admin = await as('founder@test.naukrisala.in'), aq = await as('aq' + D), div = await as('divyanka' + D), anon = createClient(U, A, { auth: { persistSession: false } })
sql(`delete from leads where mobile='+919811300001'`); sql(`insert into leads (full_name,mobile,whatsapp,owner_id,stage,source) values ('Reply Test','+919811300001','+919811300001',(select id from users where email like 'aq@%'),'assigned','Manual')`)
const id = sql(`select id from leads where mobile='+919811300001'`), state = () => sql(`select stage||'|'||coalesce(last_contacted_at::text,'never')||'|'||attempts from leads where id='${id}'`), before = state()
const draft = crypto.randomUUID(), ev = (c: typeof admin, e: string, d = draft) => c.rpc('wa_draft_event', { p_lead: id, p_draft: d, p_event: e, p_template: 'first_contact' }), list = () => sql(`select string_agg(actor_name||': '||summary, ' / ' order by id) from activities where lead_id='${id}' and kind='whatsapp'`)
await ev(aq, 'opened'); await ev(aq, 'opened'); check('Opening twice: one "draft opened", nothing marked sent', list() === 'A Q: WhatsApp draft opened', list())
check('Lead not changed by opening', state() === before, state())
const rs = await Promise.all([ev(aq, 'sent'), ev(aq, 'sent'), ev(aq, 'sent')]); check('Three taps at once: one confirmation', rs.filter((r) => r.data === 'recorded').length === 1 && rs.every((r) => !r.error) && sql(`select count(*) from activities where lead_id='${id}' and meta->>'event'='sent'`) === '1', rs)
check('Label is "Sent · staff confirmed" with the person', list().includes('A Q: WhatsApp reply: Sent · staff confirmed'), list()); check('Lead stage and last contact stay as they were', state() === before, state())
await ev(aq, 'sent', crypto.randomUUID()); check('A new draft gets its own entry', sql(`select count(*) from activities where lead_id='${id}' and meta->>'event'='sent'`) === '2')
check('No message text or link stored', sql(`select count(*) from activities where lead_id='${id}' and (meta::text ~ 'text|http|phone' or summary ~ 'http')`) === '0')
let r = await ev(div, 'sent', crypto.randomUUID()); check('Someone without access to the lead cannot record', r.error); r = await ev(anon, 'sent'); check('No login cannot record', r.error); r = await ev(aq, 'delivered'); check('Other events are refused', r.error)
const ed = await aq.rpc('lead_update', { p_id: id, p: { full_name: 'Reply Test', mobile: '9811300001', whatsapp: '12345' } }); check('Wrong WhatsApp number is refused on edit', /WhatsApp number/.test(ed.error?.message ?? ''), ed)
const ok = await aq.rpc('lead_update', { p_id: id, p: { full_name: 'Reply Test', mobile: '9811300001', whatsapp: '9811300002' } }); check('Corrected number is saved', !ok.error && sql(`select whatsapp from leads where id='${id}'`) === '+919811300002', ok)
console.log(`${n - failed} of ${n} passed`); process.exit(failed ? 1 : 0)
