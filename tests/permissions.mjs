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

const emailOf = {}
const tag = Date.now(), mail = (x) => `${x}.${tag}@test.naukrisala.in`
let r = await anon.rpc('claim_first_admin', { p_code: 'wrong-code', p_full_name: 'Evil', p_email: mail('evil'), p_password: PW })
check('Wrong setup code is refused', /not right/.test(r.error?.message), r)
r = await anon.rpc('claim_first_admin', { p_code: process.env.SETUP_CODE ?? 'local-test-setup-code', p_full_name: 'Test Admin', p_email: mail('admin'), p_password: PW })
if (r.error) throw new Error(r.error.message + ' (start from an empty database)')
const admin = await as(mail('admin'))
const A = (await admin.auth.getUser()).data.user.id
const add = async (key, role, boss) => { const { data, error } = await admin.rpc('admin_add_user', { p_email: mail(key), p_password: PW, p_full_name: 'Test ' + key, p_role: role, p_manager_id: boss, ...T }); if (error) throw error; await svc.from('users').update({ must_change_password: false }).eq('id', data); return data }
const M1 = await add('m1', 'manager', A), M2 = await add('m2', 'manager', A)
const C1 = await add('c1', 'caller', M1), C2 = await add('c2', 'caller', M1), C3 = await add('c3', 'caller', M2)
for (const [k, id] of Object.entries({ admin: A, m1: M1, m2: M2, c1: C1, c2: C2, c3: C3 })) emailOf[id] = mail(k)
const m1 = await as(mail('m1')), c1 = await as(mail('c1')), c3 = await as(mail('c3'))
const edit = (c, id, x) => c.rpc('admin_update_user', { p_id: id, p_email: emailOf[id], p_full_name: 'Test x', ...T, ...x })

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
  r = await c.rpc('admin_reset_password', { p_id: C2, p_password: 'Hacked-123' }); check(`${who} cannot reset passwords`, Boolean(r.error), r)
  r = await c.rpc('admin_add_user', { p_email: mail('x' + who), p_password: PW, p_full_name: 'Evil', p_role: 'admin', p_manager_id: null, ...T }); check(`${who} cannot add people`, Boolean(r.error), r)
  r = await c.rpc('admin_remove_samples'); check(`${who} cannot remove users`, Boolean(r.error), r)
}
r = await c1.from('users').insert({ id: C1, full_name: 'x', email: 'x', role: 'admin' }); check('Caller cannot insert users', Boolean(r.error), r)
r = await admin.from('users').delete().eq('id', C2); check('Even Admin cannot delete a person', Boolean(r.error), r)
r = await anon.rpc('claim_first_admin', { p_code: 'local-test-setup-code', p_full_name: 'Second', p_email: mail('second'), p_password: PW }); check('First setup works only once', /already done/.test(r.error?.message), r)
r = await admin.rpc('admin_add_user', { p_email: mail('c1'), p_password: PW, p_full_name: 'Dup', p_role: 'caller', p_manager_id: M1, ...T }); check('Duplicate email is refused', /already has a login/.test(r.error?.message), r)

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
r = await createClient(URL_, ANON, opts).auth.signInWithPassword({ email: mail('c3'), password: PW }); check('Deactivated person cannot log in', Boolean(r.error), r.error?.code)
r = await c3.from('app_settings').select('*'); check('Deactivated person cannot read settings', r.data?.length === 0, r)
r = await admin.rpc('admin_set_active', { p_id: C3, p_active: true }); check('Reactivating restores access', !r.error && same(await ids(await as(mail('c3'))), [C3]), r)
r = await admin.rpc('admin_reset_password', { p_id: C1, p_password: 'Fresh-pass-77' }); check('Admin can reset a password', !r.error, r)
r = await createClient(URL_, ANON, opts).auth.signInWithPassword({ email: mail('c1'), password: 'Fresh-pass-77' }); check('New password works, old flag set', !r.error, r.error)
r = await edit(admin, C2, { p_email: 'moved.' + mail('c2'), p_role: 'caller', p_manager_id: M2 }); emailOf[C2] = 'moved.' + mail('c2')
r = await createClient(URL_, ANON, opts).auth.signInWithPassword({ email: emailOf[C2], password: PW }); check('Changed email works for login', !r.error, r.error)

console.log('\nHistory and settings')
r = await admin.from('audit_log').select('*'); check('Admin sees the audit log, with who did it', r.data?.some((x) => x.actor_id === A && x.action === 'user_deactivated'), r)
const logId = r.data?.[0]?.id
check('Manager cannot read the audit log', (await m1.from('audit_log').select('id')).data?.length === 0)
check('Caller cannot read the audit log', (await c1.from('audit_log').select('id')).data?.length === 0)
r = await admin.from('audit_log').delete().eq('id', logId); check('Admin cannot delete history', Boolean(r.error), r)
r = await svc.from('audit_log').update({ action: 'x' }).eq('id', logId); check('The server key cannot edit history', Boolean(r.error), r)
r = await m1.from('app_settings').update({ value: { start: '00:00', end: '23:00', days: [1] } }).eq('key', 'working_hours').select(); check('Manager cannot change working hours', !r.data?.length, r)
r = await admin.from('app_settings').update({ value: { start: '09:30', end: '19:00', days: [1, 2, 3, 4, 5, 6] } }).eq('key', 'working_hours').select(); check('Admin can change working hours', r.data?.length === 1, r)

console.log('\nLeads and calls')
await admin.from('app_settings').select('key')
const lead = async (c, x) => c.rpc('lead_create', { p: { full_name: 'Lead ' + x.m, mobile: x.m, course: 'AML & KYC', source: 'Manual', owner_id: x.owner ?? '' } })
r = await lead(admin, { m: '9876500001', owner: C1 }); const L1 = r.data; check('Admin adds a lead for Caller 1', !r.error, r)
r = await lead(admin, { m: '98765 00001' }); check('Same mobile is refused, even typed differently', /already a lead/.test(r.error?.message), r)
r = await lead(c1, { m: '9876500002', owner: C3 }); const L2 = r.data; check('A caller adding a lead always gets it themselves', !r.error && (await c1.from('leads').select('owner_id').eq('id', L2)).data?.[0]?.owner_id === C1, r)
r = await lead(c3, { m: '9876500003' }); const L3 = r.data
check('Caller sees only own leads', same((await c1.from('leads').select('id')).data.map((x) => x.id), [L1, L2]))
check('Caller cannot open another caller\'s lead', (await c1.from('leads').select('id').eq('id', L3)).data?.length === 0)
r = await c1.rpc('lead_note', { p_id: L3, p_text: 'x' }); check('Caller cannot write on another caller\'s lead', Boolean(r.error), r)
check('Manager sees own team\'s leads only', same((await m1.from('leads').select('id')).data.map((x) => x.id), [L1, L2]))
r = await c1.from('leads').update({ stage: 'enrolled' }).eq('id', L1).select(); check('Direct table edits are blocked', !r.data?.length, r)
r = await c1.rpc('lead_assign', { p_ids: [L1], p_owner: C1 }); check('Caller cannot reassign', Boolean(r.error), r)
r = await m1.rpc('lead_assign', { p_ids: [L1], p_owner: C3 }); check('Manager cannot assign outside own team', Boolean(r.error), r)
r = await c1.rpc('call_log', { p_lead: L1, p_outcome: 'connected', p_duration: 75, p_note: '', p_next: null }); check('Connected call needs a note', /note/.test(r.error?.message), r)
r = await c1.rpc('call_log', { p_lead: L1, p_outcome: 'no_answer', p_duration: 0, p_note: '', p_next: null }); check('No answer needs a callback time', /call back/.test(r.error?.message), r)
const next = new Date(Date.now() + 864e5).toISOString()
r = await c1.rpc('call_log', { p_lead: L1, p_outcome: 'no_answer', p_duration: 0, p_note: '', p_next: next }); check('No answer with callback saves', !r.error && r.data?.task_id, r)
const lr = (await c1.from('leads').select('stage, attempts, next_follow_up_at').eq('id', L1).single()).data
check('Lead updated: attempting, 1 attempt, follow-up set', lr.stage === 'attempting' && lr.attempts === 1 && lr.next_follow_up_at, lr)
check('Follow-up task created for the caller', (await c1.from('tasks').select('id').eq('lead_id', L1)).data?.length === 1)
r = await c1.rpc('call_log', { p_lead: L1, p_outcome: 'interested', p_duration: 130, p_note: 'Wants demo', p_next: null }); check('Interested call moves stage', !r.error && (await c1.from('leads').select('stage').eq('id', L1).single()).data.stage === 'interested', r)
const tl = (await m1.from('activities').select('kind').eq('lead_id', L1)).data.map((x) => x.kind)
check('Timeline has created, assigned, calls, task, stage', ['created','assigned','call','task','stage'].every((k) => tl.includes(k)), tl)
const call = (await c1.from('calls').select('id').eq('lead_id', L1).limit(1)).data[0]
r = await c1.from('calls').update({ outcome: 'converted' }).eq('id', call.id).select(); check('Callers cannot edit call records', !r.data?.length, r)
r = await svc.from('calls').update({ note: 'changed' }).eq('id', call.id); check('Even the server key cannot change a call', Boolean(r.error), r)
r = await svc.from('activities').delete().eq('lead_id', L1); check('Timeline cannot be deleted', Boolean(r.error), r)
check('Manager sees the calls live', (await m1.from('calls').select('id').eq('lead_id', L1)).data?.length === 2)
r = await admin.rpc('lead_assign', { p_ids: [L1], p_owner: C2 })
check('After reassignment old caller still sees the lead they called', !r.error && (await c1.from('leads').select('id').eq('id', L1)).data?.length === 1, r)
r = await c1.rpc('lead_set_stage', { p_id: L2, p_stage: 'lost' }); check('Lost needs a reason', /reason/.test(r.error?.message), r)
r = await c1.rpc('lead_import', { p_rows: [] }); check('Callers cannot import', Boolean(r.error), r)
r = await admin.rpc('lead_import', { p_rows: [{ full_name: 'Imp A', mobile: '9876500101', owner_email: emailOf[C3] }, { full_name: 'Imp B', mobile: '9876500101' }, { full_name: 'Dup', mobile: '9876500001' }, { full_name: 'Bad', mobile: '12345' }] })
check('Import: 1 created, 2 duplicates, 1 invalid', r.data?.created === 1 && r.data.duplicates.length === 2 && r.data.invalid.length === 1, r)
r = await c1.rpc('call_queue', { p_filter: 'all' }); check('Queue shows only my workable leads', !r.error && r.data.every((x) => x.owner_id === C1), r)

console.log('\nTasks')
r = await c1.rpc('task_create', { p: { title: 'Do thing', assignee_id: C2 } }); check('Caller cannot give tasks to others', Boolean(r.error), r)
r = await m1.rpc('task_create', { p: { title: 'Prepare demo list', assignee_id: C1, proof_required: true } }); const T1 = r.data; check('Manager gives a task to own caller', !r.error, r)
r = await c1.rpc('task_set_status', { p_id: T1, p_status: 'completed', p_text: '' }); check('Proof needed before done', /proof/.test(r.error?.message), r)
r = await c1.rpc('task_set_status', { p_id: T1, p_status: 'completed', p_text: 'sheet link' }); check('With proof it goes for review', !r.error && (await m1.from('tasks').select('status').eq('id', T1).single()).data.status === 'submitted', r)
r = await m1.rpc('task_set_status', { p_id: T1, p_status: 'completed' }); check('Manager approves', !r.error && (await m1.from('tasks').select('status').eq('id', T1).single()).data.status === 'completed', r)
check('Caller 3 cannot see that task', (await c3.from('tasks').select('id').eq('id', T1)).data?.length === 0)

console.log(`\n${n - failed} of ${n} passed`)
process.exit(failed ? 1 : 0)
