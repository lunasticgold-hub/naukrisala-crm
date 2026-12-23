// Unassigned leads open for Admin only; an assigned lead opens for that person, their manager and Admin. Local database only. Run after tests/workspace.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
const opts = { auth: { persistSession: false, autoRefreshToken: false } }
let failed = 0, n = 0, r
const check = (name, ok, info = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 500)}`) }
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
const as = async (e) => { const c = createClient(URL_, ANON, opts); const { error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw new Error(e + ': ' + error.message); return c }
const L = (u) => `${u}@login.naukrisala-crm.in`
const admin = await as('founder@test.naukrisala.in'), tan = await as(L('tanisha')), sneha = await as(L('sneha')), div = await as(L('divyanka')), van = await as(L('vandana')), aq = await as(L('aq'))
const U = Object.fromEntries((await admin.from('users').select('id,email')).data.map((u) => [u.email.split('@')[0], u.id]))
sql(`update public.app_settings set value='false' where key='auto_assign'`)
// Live: only Vandana reports to Tanisha.
sql(`delete from reporting_lines where manager_id='${U.tanisha}' and user_id<>'${U.vandana}'`)
const sees = async (c, id) => ({ row: (await c.from('leads').select('id').eq('id', id)).data?.length === 1, queue: (await c.rpc('call_queue', { p_filter: 'all' })).data?.some((x) => x.id === id) ?? false, list: (await c.from('activities').select('id').eq('lead_id', id)).data?.length > 0 })
const none = (x) => !x.row && !x.queue && !x.list, everyone = { Tanisha: tan, Sneha: sneha, Divyanka: div, Vandana: van, Caller: aq }
const token = 'test-key-' + Date.now(); sql(`insert into app.secrets (key, hash) values ('webhook_token', extensions.crypt('${token}', extensions.gen_salt('bf'))) on conflict (key) do update set hash = excluded.hash`)
r = await createClient(URL_, ANON, opts).rpc('webhook_lead', { p_token: token, p: { full_name: 'Web Lead', mobile: '9844400001', source: 'Website Popup' } }); const w = r.data?.id; check('Website lead arrives', Boolean(w), r)
check('Admin sees it', (await sees(admin, w)).row && (await sees(admin, w)).queue)
for (const [n_, c] of Object.entries(everyone)) check(`${n_} does not see an unassigned lead anywhere`, none(await sees(c, w)), await sees(c, w))
check('Only Admin is told its name', sql(`select string_agg(distinct u.role::text, ',') from notifications n join users u on u.id=n.user_id where n.title like '%Web Lead%'`) === 'admin')
r = await tan.rpc('lead_find_mobile', { p_mobile: '9844400001' }); check('Number check does not give a name or id', r.data.exists && !r.data.name && !r.data.id && !r.data.owner, r)
r = await tan.rpc('lead_assign', { p_ids: [w], p_owner: U.tanisha }); check('Manager cannot take an unassigned lead', r.data === 0 && !sql(`select coalesce(owner_id::text,'') from leads where id='${w}'`), r)
r = await tan.rpc('lead_update', { p_id: w, p: { city: 'X' } }); check('…or edit it', Boolean(r.error), r)
r = await tan.rpc('ai_context_match', { p_q: 'tell me about Lead named Web' }); check('Ask Brain does not find it for her', !r.data.leads.includes(w), r)
check('Members without leads have no Leads menu', (await sneha.rpc('in_calling_me')).data === false)

r = await admin.rpc('lead_assign', { p_ids: [w], p_owner: U.sneha }); check('Admin assigns it to Sneha (not in Calling)', r.data === 1, r)
check('Sneha now sees it, also in her queue and menu', Object.values(await sees(sneha, w)).every(Boolean) && (await sneha.rpc('in_calling_me')).data === true, await sees(sneha, w))
for (const [n_, c] of Object.entries(everyone)) if (n_ !== 'Sneha') check(`${n_} still does not`, none(await sees(c, w)))
r = await sneha.rpc('call_log', { p_lead: w, p_outcome: 'interested', p_duration: 10, p_note: 'wants fees', p_next: null }); check('Sneha can log a call on it', !r.error, r)
r = await sneha.rpc('lead_assign', { p_ids: [w], p_owner: U.divyanka }); check('Sneha cannot pass it on', Boolean(r.error), r)
r = await admin.rpc('lead_assign', { p_ids: [w], p_owner: U.divyanka }); check('Reassigned to Divyanka: she sees it, Sneha does not', (await sees(div, w)).row && !(await sees(sneha, w)).row, r)
r = await admin.rpc('lead_assign', { p_ids: [w], p_owner: U.vandana }); check('Given to Vandana: her manager Tanisha sees it too', (await sees(van, w)).row && (await sees(tan, w)).row, r)
await tan.rpc('call_log', { p_lead: w, p_outcome: 'no_answer', p_duration: 5, p_note: null, p_next: null })
r = await admin.rpc('lead_assign', { p_ids: [w], p_owner: null }); check('Back to unassigned: hidden again, even from someone who called it', none(await sees(tan, w)) && none(await sees(van, w)) && (await sees(admin, w)).row, r)

r = await tan.rpc('lead_create', { p: { full_name: 'Tan Lead', mobile: '9844400002', source: 'Manual' } }); check('A lead Tanisha adds herself is hers', sql(`select owner_id from leads where id='${r.data}'`) === U.tanisha, r)
r = await tan.rpc('lead_import', { p_rows: [{ full_name: 'Tan Import', mobile: '9844400003' }] }); check('…also from a file', sql(`select owner_id from leads where mobile='+919844400003'`) === U.tanisha, r)
r = await admin.rpc('lead_create', { p: { full_name: 'Adm Lead', mobile: '9844400004', source: 'Manual' } }); check('A lead Admin adds stays unassigned', sql(`select owner_id is null from leads where id='${r.data}'`) === 't', r)

const bell = (who, like) => Number(sql(`select count(*) from notifications where user_id='${U[who]}' and title like '${like}'`))
sql(`delete from notifications where kind='lead'`); const mk = async (i) => (await admin.rpc('lead_create', { p: { full_name: 'Bell ' + i, mobile: '984440001' + i, source: 'Manual', course: 'AML & KYC' } })).data, b = [await mk(1), await mk(2), await mk(3)]
await admin.rpc('lead_assign', { p_ids: [b[0]], p_owner: U.sneha }); check('One lead: Sneha gets one notice with the name', bell('sneha', 'New lead for you: Bell 1') === 1 && sql(`select link from notifications where user_id='${U.sneha}' and kind='lead'`) === '/leads/' + b[0])
await admin.rpc('lead_assign', { p_ids: b, p_owner: U.divyanka }); check('Three leads at once: one notice, not three', bell('divyanka', '3 new leads for you') === 1 && bell('divyanka', '%') >= 1 && sql(`select count(*) from notifications where user_id='${U.divyanka}' and kind='lead'`) === '1'); check('Lead moved on: the old notice with the name is gone', bell('sneha', '%Bell%') === 0)
await admin.rpc('lead_assign', { p_ids: b, p_owner: U.divyanka }); check('Same person again: no second notice', sql(`select count(*) from notifications where user_id='${U.divyanka}' and kind='lead'`) === '1')
r = await admin.rpc('lead_assign', { p_ids: [b[0]], p_owner: null }); check('Unassign: hidden from her, back to New', r.data === 1 && none(await sees(div, b[0])) && sql(`select stage from leads where id='${b[0]}'`) === 'new', r)
sql(`update leads set stage='demo_booked' where id='${b[1]}'`); await admin.rpc('lead_assign', { p_ids: [b[1]], p_owner: null }); check('Unassign keeps a stage that work was done on', sql(`select stage from leads where id='${b[1]}'`) === 'demo_booked')
r = await div.rpc('lead_assign', { p_ids: [b[2]], p_owner: null }); check('A member cannot unassign', Boolean(r.error)); await admin.rpc('lead_create', { p: { full_name: 'Bell 4', mobile: '9844400014', source: 'Manual', owner_id: U.vandana } }); check('Added and given in one step: told too', bell('vandana', 'New lead for you: Bell 4') === 1)
await admin.rpc('lead_import', { p_rows: [{ full_name: 'Bell 5', mobile: '9844400015', owner_email: 'vandana' }, { full_name: 'Bell 6', mobile: '9844400016', owner_email: 'vandana' }] }); check('Imported with a name: one notice', bell('vandana', '2 new leads for you') === 1); await admin.rpc('lead_assign', { p_ids: [b[0]], p_owner: U['founder'] ?? sql(`select id from users where role='admin'`) }); check('Giving a lead to yourself: no notice', sql(`select count(*) from notifications n join users u on u.id=n.user_id where u.role='admin' and n.kind='lead' and n.title like 'New lead for you%'`) === '0')
console.log(`\n${n - failed}/${n} passed`); process.exit(failed ? 1 : 0)
