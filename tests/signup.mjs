// Create account: a new person must reach nothing until Admin adds them. Local database only. Run after tests/workspace.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: U, NEXT_PUBLIC_SUPABASE_ANON_KEY: A } = process.env
if (!/localhost|127\.0\.0\.1/.test(U)) throw new Error('Refusing to run on a live project.')
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
let failed = 0, n = 0; const check = (t, ok, i = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${t}${ok ? '' : ' -> ' + JSON.stringify(i)?.slice(0, 900)}`) }
const cl = () => createClient(U, A, { auth: { persistSession: false } }), anon = cl(), P = 'Test-pass-1234'
const as = async (e, p = P) => { const c = cl(); const r = await c.auth.signInWithPassword({ email: e, password: p }); c.err = r.error; return c }
const admin = await as('founder@test.naukrisala.in'), up = (l, x = {}) => anon.rpc('signup', { p_name: 'New Person', p_login: l, p_password: P, p_phone: '', p_about: '', ...x })
sql(`delete from auth.users where id in (select id from signup_requests) or email like 'newone%' or email like 'newtwo%'`)
let r = await up('newone'); check('Anyone can create an account', r.data === 'newone@login.naukrisala-crm.in', r); r = await up('NEWONE'); check('Same username refused', /already has/.test(r.error?.message)); r = await up('founder@test.naukrisala.in'); check('Existing email refused, its password unchanged', r.error && !(await as('founder@test.naukrisala.in')).err)
for (const [t, l, x] of [['weak password', 'aa1', { p_password: 'short' }], ['no name', 'aa2', { p_name: '' }], ['bad username', 'a b', {}], ['fake internal address', 'x@login.naukrisala-crm.in', {}]]) check(`Refused: ${t}`, (await up(l, x)).error)
check('Admin is notified', sql(`select count(*) from notifications where title='New account: New Person'`) === '1')
const me = await as('newone@login.naukrisala-crm.in'); check('They can log in', !me.err)
const tables = sql(`select string_agg(c.relname, ',') from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','v') and has_table_privilege('authenticated', c.oid, 'select')`).split(','), leaks = []
for (const t of tables) { const { data } = await me.from(t).select('*').limit(3); if (data?.length) leaks.push(t) }
console.log(`      ${tables.length} tables tried, rows seen in: ${leaks.join(', ') || 'none'}`); check('No team data readable (only their own request)', leaks.every((t) => ['signup_requests', 'departments', 'courses', 'app_settings'].includes(t)), leaks)
const fns = JSON.parse(sql(`select json_agg(json_build_object('n', p.proname, 'a', p.proargnames[1:p.pronargs], 't', (select array_agg(format_type(x, null)) from unnest(p.proargtypes) x), 'v', p.provolatile, 'd', pronargdefaults)) from pg_proc p where pronamespace='public'::regnamespace and prokind='f' and has_function_privilege('authenticated', p.oid, 'execute')`))
const uid = sql(`select id from leads limit 1`), val = (t) => (t === 'uuid' ? uid : /\[\]/.test(t) ? [] : /int|numeric/.test(t) ? 1 : t === 'boolean' ? true : t === 'jsonb' ? { full_name: 'Hack', mobile: '9811999999', title: 'x', text: 'x' } : /date|timestamp/.test(t) ? '2026-12-23' : t === 'user_role' ? 'admin' : 'x')
const count = () => sql(`select (select count(*) from leads)||','||(select count(*) from tasks)||','||(select count(*) from calls)||','||(select count(*) from users)||','||(select count(*) from activities)||','||(select count(*) from notifications)||','||(select count(*) from trash_items)||','||(select md5(string_agg(value::text,'' order by key)) from app_settings)||','||(select count(*) from brain_pages)`), before = count(), open = []
for (const f of fns) { if (['signup', 'change_my_password'].includes(f.n)) continue; const args = Object.fromEntries((f.a ?? []).map((k, i) => [k, val(f.t[i])])); const { data, error } = await me.rpc(f.n, args); if (!error && data !== null && data !== false && !(Array.isArray(data) && !data.length)) open.push(f.n + '=' + JSON.stringify(data).slice(0, 110)) }
console.log(`      ${fns.length} functions tried. Answered with something:`); open.forEach((o) => console.log('        ' + o)); check('No function changed any data', count() === before, [before, count()])
check('They cannot make themselves a member', (await me.from('users').insert({ id: (await me.auth.getUser()).data.user.id, full_name: 'X Y', email: 'x', role: 'admin' })).error && (await me.rpc('admin_signup_approve', { p_id: (await me.auth.getUser()).data.user.id, p_department: 'calling', p_manager: null })).error)
const id = sql(`select id from signup_requests where email like 'newone%'`), boss = sql(`select id from users where role='admin' limit 1`)
check('Department is required', (await admin.rpc('admin_signup_approve', { p_id: id, p_department: '', p_manager: boss })).error); r = await admin.rpc('admin_signup_approve', { p_id: id, p_department: 'social', p_manager: boss }); check('Admin adds them: Member of one department', !r.error && sql(`select role::text||must_change_password::text||(select string_agg(department_id,',') from user_departments d where d.user_id=u.id) from users u where id='${id}'`) === 'callerfalsesocial', r)
check('Now they have a profile, still no leads', (await me.from('users').select('id').eq('id', id)).data?.length === 1 && !(await me.from('leads').select('id')).data?.length)
await up('newtwo@example.com'); const id2 = sql(`select id from signup_requests where email='newtwo@example.com'`); r = await admin.rpc('admin_signup_decline', { p_id: id2 }); check('Declined: account deleted', !r.error && (await as('newtwo@example.com')).err); check('Decline cannot delete a team member', (await admin.rpc('admin_signup_decline', { p_id: id })).error)
await admin.rpc('admin_signup_open', { p_open: false }); check('Switched off: no new accounts', (await up('newthree')).error); await admin.rpc('admin_signup_open', { p_open: true })
console.log(`${n - failed} of ${n} passed`); process.exit(failed ? 1 : 0)
