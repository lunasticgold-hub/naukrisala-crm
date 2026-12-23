// Regression tests for the audit of 24 Dec 2026 (migration 0024). Local stack only. Run after tests/workspace.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { allRows, csvCell } from '../src/lib/rows.ts'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_ = '', NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON = '' } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
const opts = { auth: { persistSession: false, autoRefreshToken: false } }
let failed = 0, n = 0, r: any
const check = (name: string, ok: unknown, info: unknown = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 400)}`) }
const sql = (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
const as = async (e: string, pw = 'Test-pass-1234') => { const c = createClient(URL_, ANON, opts); const { error } = await c.auth.signInWithPassword({ email: e, password: pw }); if (error) throw new Error(e + ': ' + error.message); return c }
const L = (u: string) => `${u}@login.naukrisala-crm.in`
const abhi = await as('founder@test.naukrisala.in'), tan = await as(L('tanisha')), van = await as(L('vandana')), sne = await as(L('sneha')), kus = await as(L('kushagra')), anon = createClient(URL_, ANON, opts)
const id = (name: string) => sql(`select id from users where full_name='${name}'`), one = (q: string) => Number(sql(`select count(*) from ${q}`))
const at = (d: number) => new Date(Date.now() + d * 864e5).toISOString()
sql(`update app_settings set value='false' where key='auto_assign'`)

// ---- A1 edit lead
const lead = (await abhi.rpc('lead_create', { p: { full_name: 'Audit One', mobile: '9822200011', whatsapp: '9822200012', email: 'a@one.in', city: 'Pune', course: 'AML & KYC', source: 'Manual' } })).data as any; const A = lead?.id ?? sql(`select id from leads where full_name='Audit One'`)
const v = (c: string) => sql(`select coalesce(${c}::text,'-') from leads where id='${A}'`)
await abhi.rpc('lead_update', { p_id: A, p: { state: 'Maharashtra' } })
check('A1 changing one field leaves the others alone', v('city') === 'Pune' && v('state') === 'Maharashtra' && v('email') === 'a@one.in' && v('full_name') === 'Audit One' && v('whatsapp').endsWith('9822200012'), [v('city'), v('state'), v('email'), v('whatsapp')])
await Promise.all([abhi.rpc('lead_update', { p_id: A, p: { city: 'Nashik' } }), abhi.rpc('lead_update', { p_id: A, p: { current_company: 'ACME' } })]); check('A1 two people saving different fields: both kept', v('city') === 'Nashik' && v('current_company') === 'ACME')
await abhi.rpc('lead_update', { p_id: A, p: { city: '' } }); check('A1 a field can still be emptied on purpose', v('city') === '-')
await abhi.rpc('lead_update', { p_id: A, p: { whatsapp: '' } }); check('A1 empty WhatsApp follows the mobile', v('whatsapp') === v('mobile'))
await abhi.rpc('lead_update', { p_id: A, p: { mobile: '9822200013' } }); check('A1 …and moves with it when the mobile changes', v('whatsapp') === v('mobile') && v('mobile').endsWith('9822200013'))
check('A1 a wrong mobile is refused', (await abhi.rpc('lead_update', { p_id: A, p: { mobile: '123' } })).error); check('A1 an outsider cannot edit', (await sne.rpc('lead_update', { p_id: A, p: { city: 'X' } })).error)

// ---- A3 assign, A2 call
sql(`delete from notifications where user_id='${id('Vandana')}'`)
await Promise.all([1, 2, 3].map(() => abhi.rpc('lead_assign', { p_ids: [A], p_owner: id('Vandana') }))); check('A3 assigned three times at once: Vandana told once', one(`notifications where user_id='${id('Vandana')}' and kind='lead'`) === 1, one(`notifications where user_id='${id('Vandana')}' and kind='lead'`))
const when = at(1), call = (o = {}) => van.rpc('call_log', { p_lead: A, p_outcome: 'interested', p_duration: 60, p_note: 'Wants AML', p_next: when, ...o })
r = await Promise.all([call(), call(), call()]); check('A2 same call saved three times at once: one call, one follow-up', one(`calls where lead_id='${A}'`) === 1 && one(`tasks where lead_id='${A}' and status='todo'`) === 1, r)
check('A2 every tap gets the same answer', r.every((x: any) => !x.error && x.data.call_id === r[0].data.call_id), r)
await call({ p_note: 'Spoke again, wants fees' }); check('A2 a different call right after is still saved', one(`calls where lead_id='${A}'`) === 2)
sql(`set session_replication_role=replica; update calls set created_at=created_at-interval '1 minute' where lead_id='${A}'`); await call(); check('A2 the same outcome a minute later is a new call', one(`calls where lead_id='${A}'`) === 3)

// ---- A3 task proof
const t = (await abhi.rpc('task_create', { p: { title: 'Audit proof', assignee_id: id('Sneha'), due_at: at(1), proof_required: true } })).data.id
await Promise.all([1, 2, 3].map(() => sne.rpc('task_set_status', { p_id: t, p_status: 'completed', p_text: 'https://proof.example/x' }))); check('A3 proof sent three times at once: giver told once', one(`notifications where title like 'Proof sent: Audit proof%'`) === 1, one(`notifications where title like 'Proof sent: Audit proof%'`))
await sne.rpc('task_set_status', { p_id: t, p_status: 'completed', p_text: 'https://proof.example/better' }); check('A3 a new proof link is still accepted', sql(`select proof from tasks where id='${t}'`) === 'https://proof.example/better')
await Promise.all([1, 2].map(() => abhi.rpc('task_set_status', { p_id: t, p_status: 'completed' }))); check('A3 proof approved once', sql(`select status from tasks where id='${t}'`) === 'completed' && one(`notifications where title like 'Proof approved: Audit proof%'`) === 1)

// ---- A4 passwords
for (const pw of ['', 'a', '1234567', 'x'.repeat(73)]) { check(`A4 own password of ${pw.length} letters refused`, (await kus.rpc('change_my_password', { p_password: pw })).error); check(`A4 Admin cannot set ${pw.length} letters either`, (await abhi.rpc('admin_reset_password', { p_id: id('Kushagra'), p_password: pw })).error) }
check('A4 the old password still works after refusals', await as(L('kushagra')).catch(() => null)); check('A4 a good password is accepted', !(await kus.rpc('change_my_password', { p_password: 'Test-pass-1234' })).error)

// ---- A5 Google account
sql(`delete from app.google_account`); const proof = 'p'.repeat(64)
check('A5 only Admin can save', (await tan.rpc('google_save', { p_email: 'f@g.com', p_scopes: 'c', p_enc: 'SEALED', p_proof: proof })).error); r = await abhi.rpc('google_save', { p_email: 'f@g.com', p_scopes: 'c', p_enc: 'SEALED', p_proof: proof }); check('A5 Admin saves', !r.error, r)
for (const [who, c] of Object.entries({ Sneha: sne, Tanisha: tan, Abhigyan: abhi })) check(`A5 ${who} gets nothing without the server’s proof`, !(await c.rpc('google_sealed_for_booking', { p_proof: 'guess' })).data)
check('A5 the server gets it', (await sne.rpc('google_sealed_for_booking', { p_proof: proof })).data?.enc === 'SEALED'); check('A5 nothing without login', (await anon.rpc('google_sealed_for_booking', { p_proof: proof })).error); check('A5 the proof itself is not stored', !sql(`select hash from app.secrets where key='google_server'`).includes('pppp')); sql(`delete from app.secrets where key='google_server'`)
await sne.rpc('google_link_server', { p_proof: 'q'.repeat(64) }); check('A5 a member cannot plant a proof', one(`app.secrets where key='google_server'`) === 0)
await abhi.rpc('google_link_server', { p_proof: proof }); check('A5 an account connected before keeps working after the Admin opens the CRM', (await sne.rpc('google_sealed_for_booking', { p_proof: proof })).data?.enc === 'SEALED')
await abhi.rpc('google_link_server', { p_proof: 'z'.repeat(64) }); check('A5 the proof is not replaced later', (await sne.rpc('google_sealed_for_booking', { p_proof: proof })).data?.enc === 'SEALED'); sql(`delete from app.google_account; delete from app.secrets where key='google_server'`)

// ---- A6 retired functions
const gone = sql(`select string_agg(p.proname, ',') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (proname like 'worker\\_%' or proname in ('admin_new_worker_token','wa_request','meeting_play_ticket','server_public','server_configured')) and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))`)
check('A6 the retired server’s functions are closed', gone === '', gone); check('A6 calling one is refused', (await anon.rpc('worker_heartbeat', { p_token: 'x' })).error)

// ---- A7 more than 1,000 rows
sql(`insert into leads(full_name,mobile,source,course,stage,created_at) select 'Bulk '||g,'+9170'||lpad(g::text,8,'0'),'CSV Import','AML & KYC','new',now()-interval '40 days' from generate_series(1,2300) g`)
check('A7 one request gives at most 1,000', (await abhi.from('leads').select('id').limit(5000)).data!.length === 1000)
const all = await allRows<{ id: string }>((a, z) => abhi.from('leads').select('id').order('created_at', { ascending: false }).order('id').range(a, z)); check('A7 all leads arrive, none twice', all.length === one('leads') && new Set(all.map((x) => x.id)).size === all.length, all.length)
check('A7 a failed page is an error, not a short list', await allRows(() => Promise.resolve({ data: null, error: 'x' })).then(() => false, () => true))
sql(`delete from leads where full_name like 'Bulk %'`)

// ---- A8 spreadsheet cells
for (const [i, o] of [['=HYPERLINK("http://e")', `"'=HYPERLINK(""http://e"")"`], ['+1+cmd|x', `"'+1+cmd|x"`], ['@SUM(A1)', `"'@SUM(A1)"`], ['-2+3', `"'-2+3"`], ['+91 98222 00011', '"+91 98222 00011"'], ['-5', '"-5"'], [null, '""'], ['A "b", c', '"A ""b"", c"']] as const) check(`A8 cell ${i}`, csvCell(i) === o, csvCell(i))
console.log(`\n${n - failed} of ${n} passed`); process.exit(failed ? 1 : 0)
