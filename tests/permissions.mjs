// Talks to the API directly (no screens) to prove the DATABASE enforces who can see and change what.
// For a local or throwaway Supabase project only: real users cannot be deleted afterwards.
import { createClient } from '@supabase/supabase-js'
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_) && process.env.ALLOW_REMOTE_TEST !== 'yes') throw new Error('Refusing to run on a live project.')

const opts = { auth: { persistSession: false, autoRefreshToken: false } }
const svc = createClient(URL_, SERVICE, opts)
const anon = createClient(URL_, ANON, opts)
const PW = 'Test-pass-1234'
let failed = 0, n = 0
const check = (name, ok, info = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)}`) }
const auth = async (email) => { const { data, error } = await svc.auth.admin.createUser({ email, password: PW, email_confirm: true }); if (error) throw error; return data.user.id }
const as = async (email) => { const c = createClient(URL_, ANON, opts); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw error; return c }
const T = { p_phone: null, p_calls: 40, p_connects: 15, p_demos: 3, p_tasks: 10 }
const ids = async (c) => ((await c.from('users').select('id')).data ?? []).map((r) => r.id).sort()
const same = (a, b) => JSON.stringify(a) === JSON.stringify([...b].sort())

const tag = Date.now(), mail = (x) => `${x}.${tag}@test.naukrisala.in`
const A = await auth(mail('admin'))
let r = await svc.rpc('create_first_admin', { p_id: A, p_full_name: 'Test Admin' })
if (r.error) throw new Error(r.error.message + ' (start from an empty database)')
const admin = await as(mail('admin'))
const add = async (key, role, boss) => { const id = await auth(mail(key)); const { error } = await admin.rpc('admin_add_user', { p_id: id, p_full_name: 'Test ' + key, p_role: role, p_manager_id: boss, ...T }); if (error) throw error; return id }
const M1 = await add('m1', 'manager', A), M2 = await add('m2', 'manager', A)
const C1 = await add('c1', 'caller', M1), C2 = await add('c2', 'caller', M1), C3 = await add('c3', 'caller', M2)
const m1 = await as(mail('m1')), c1 = await as(mail('c1')), c3 = await as(mail('c3'))
const edit = (c, id, x) => c.rpc('admin_update_user', { p_id: id, p_full_name: 'Test x', ...T, ...x })

console.log('\nWho sees whom')
check('Admin sees everyone', same(await ids(admin), [A, M1, M2, C1, C2, C3]))
check('Manager sees self and own callers only', same(await ids(m1), [M1, C1, C2]), await ids(m1))
check('Caller sees only self', same(await ids(c1), [C1]), await ids(c1))
check('Caller cannot fetch another caller by id', (await c1.from('users').select('*').eq('id', C2)).data?.length === 0)
check('Logged-out visitor is refused', Boolean((await anon.from('users').select('id')).error))
r = await c1.rpc('my_manager'); check('Caller can see only the name of who they report to', r.data?.[0]?.full_name === 'Test m1' && Object.keys(r.data[0]).length === 2, r)

console.log('\nWho can change what')
r = await c1.from('users').update({ role: 'admin' }).eq('id', C1); check('Caller cannot make self Admin', Boolean(r.error), r)
r = await c1.from('users').update({ daily_call_target: 0 }).eq('id', C1); check('Caller cannot lower own target', Boolean(r.error), r)
r = await c1.from('users').update({ must_change_password: false }).eq('id', C1); check('Caller cannot skip the password change flag', Boolean(r.error), r)
r = await m1.from('users').update({ full_name: 'Hacked' }).eq('id', C1).select(); check('Manager cannot rename a caller', !r.data?.length, r)
r = await c1.from('users').update({ full_name: 'Test c1 new' }).eq('id', C1).select('full_name'); check('Anyone can fix own name', r.data?.[0]?.full_name === 'Test c1 new', r)
for (const [who, c] of [['Manager', m1], ['Caller', c1], ['Visitor', anon]]) {
  r = await edit(c, C1, { p_role: 'admin', p_manager_id: null }); check(`${who} cannot use the admin edit function`, Boolean(r.error), r)
  r = await c.rpc('admin_set_active', { p_id: C2, p_active: false }); check(`${who} cannot deactivate people`, Boolean(r.error), r)
  r = await c.rpc('admin_mark_password_reset', { p_id: C2 }); check(`${who} cannot reset passwords`, Boolean(r.error), r)
  r = await c.rpc('create_first_admin', { p_id: C1, p_full_name: 'Evil' }); check(`${who} cannot call first setup`, Boolean(r.error), r)
}
r = await c1.from('users').insert({ id: C1, full_name: 'x', email: 'x', role: 'admin' }); check('Caller cannot insert users', Boolean(r.error), r)
r = await admin.from('users').delete().eq('id', C2); check('Even Admin cannot delete a person', Boolean(r.error), r)
r = await svc.auth.admin.deleteUser(C2); check('Deleting a real login is blocked too', Boolean(r.error), r)
r = await svc.rpc('create_first_admin', { p_id: C1, p_full_name: 'Second' }); check('First setup works only once', Boolean(r.error), r)

console.log('\nThree-role hierarchy')
r = await edit(admin, C1, { p_role: 'caller', p_manager_id: C2 }); check('Caller cannot report to a Caller', Boolean(r.error), r)
r = await edit(admin, M1, { p_role: 'manager', p_manager_id: M2 }); check('Manager cannot report to a Manager', Boolean(r.error), r)
r = await edit(admin, M1, { p_role: 'manager', p_manager_id: null }); check('Manager must report to someone', Boolean(r.error), r)
r = await edit(admin, C1, { p_role: 'team_lead', p_manager_id: M1 }); check('There is no Team Lead role', Boolean(r.error), r)
r = await edit(admin, C3, { p_role: 'caller', p_manager_id: A }); check('Caller can report straight to Admin', !r.error, r)
r = await edit(admin, A, { p_role: 'manager', p_manager_id: A }); check('The only Admin cannot be demoted', Boolean(r.error), r)
r = await admin.rpc('admin_set_active', { p_id: A, p_active: false }); check('The only Admin cannot be deactivated', Boolean(r.error), r)
r = await admin.rpc('admin_set_active', { p_id: M1, p_active: false }); check('Manager with a team cannot be deactivated', /still has 2 people/.test(r.error?.message), r)
r = await edit(admin, M1, { p_role: 'caller', p_manager_id: A }); check('Manager with a team cannot become a Caller', Boolean(r.error), r)

console.log('\nMoving and deactivating people')
await edit(admin, C2, { p_role: 'caller', p_manager_id: M2 }); check('Old manager stops seeing a moved caller at once', same(await ids(m1), [M1, C1]), await ids(m1))
r = await admin.rpc('admin_set_active', { p_id: C3, p_active: false })
check('Deactivated person sees nothing, even while still logged in', !r.error && (await ids(c3)).length === 0, r)
r = await c3.from('app_settings').select('*'); check('Deactivated person cannot read settings', r.data?.length === 0, r)
r = await admin.rpc('admin_set_active', { p_id: C3, p_active: true }); check('Reactivating restores access', !r.error && same(await ids(c3), [C3]), r)

console.log('\nHistory and settings')
r = await admin.from('audit_log').select('*'); check('Admin sees the audit log, with who did it', r.data?.some((x) => x.actor_id === A && x.action === 'user_deactivated'), r)
const logId = r.data?.[0]?.id
check('Manager cannot read the audit log', (await m1.from('audit_log').select('id')).data?.length === 0)
check('Caller cannot read the audit log', (await c1.from('audit_log').select('id')).data?.length === 0)
r = await admin.from('audit_log').delete().eq('id', logId); check('Admin cannot delete history', Boolean(r.error), r)
r = await svc.from('audit_log').update({ action: 'x' }).eq('id', logId); check('The server key cannot edit history', Boolean(r.error), r)
r = await m1.from('app_settings').update({ value: { start: '00:00', end: '23:00', days: [1] } }).eq('key', 'working_hours').select(); check('Manager cannot change working hours', !r.data?.length, r)
r = await admin.from('app_settings').update({ value: { start: '09:30', end: '19:00', days: [1, 2, 3, 4, 5, 6] } }).eq('key', 'working_hours').select(); check('Admin can change working hours', r.data?.length === 1, r)

console.log(`\n${n - failed} of ${n} passed`)
process.exit(failed ? 1 : 0)
