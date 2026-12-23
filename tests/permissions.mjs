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
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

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
r = await c1.rpc('call_log', { p_lead: L1, p_outcome: 'not_interested', p_duration: 75, p_note: '', p_next: null, p_reason: 'Not interested in course' }); check('Not interested needs a comment', /comment/.test(r.error?.message), r)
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

console.log('\nTasks: Admin review gate')
const m2 = await as(mail('m2'))
const vis = async (c, id) => (await c.from('tasks').select('id').eq('id', id)).data?.length === 1
const notes = async (c) => ((await c.from('notifications').select('title')).data ?? []).map((x) => x.title)
r = await c1.rpc('task_create', { p: { title: 'Self task', assignee_id: C1 } }); check('Self task is live at once', r.data?.live === true, r)
r = await c1.rpc('task_create', { p: { title: 'Please share the batch sheet', assignee_id: M1 } }); const P1 = r.data?.id
check('Caller → Manager task waits for review', r.data?.live === false, r)
check('Manager cannot see the pending task', !(await vis(m1, P1)))
check('Manager got no notification', !(await notes(m1)).some((t) => t.includes('batch sheet')))
check('Caller sees own sent task', await vis(c1, P1))
check('Admin sees it and was notified', (await vis(admin, P1)) && (await notes(admin)).some((t) => t.includes('batch sheet')))
check('Pending task does not appear on any timeline for the assignee', ((await m1.from('activities').select('summary').eq('task_id', P1)).data ?? []).length === 0)
r = await m1.rpc('task_review', { p_ids: [P1], p_action: 'approve' }); check('Manager cannot approve', Boolean(r.error), r)
r = await c1.rpc('task_set_status', { p_id: P1, p_status: 'completed' }); check('Pending task cannot be worked on', /waiting for Admin review/.test(r.error?.message ?? ''), r)
r = await admin.rpc('task_review', { p_ids: [P1], p_action: 'reject' }); check('Reject needs a reason', /reason/.test(r.error?.message ?? ''), r)
r = await admin.rpc('task_review', { p_ids: [P1], p_action: 'approve' })
check('Admin approves in one call → Manager now sees it', !r.error && (await vis(m1, P1)), r)
check('Manager notified on approval', (await notes(m1)).some((t) => t.includes('batch sheet')))
check('Caller told it was approved', (await notes(c1)).some((t) => t.startsWith('Approved')))
r = await svc.from('audit_log').select('action').eq('entity_id', P1); check('History shows sent + approved', ['task_sent_for_review', 'task_approved'].every((x) => r.data?.some((y) => y.action === x)), r.data)
r = await admin.rpc('task_create', { p: { title: 'Admin task', assignee_id: C3 } }); check('Admin → Caller is live instantly', r.data?.live === true && (await vis(c3, r.data.id)), r)
r = await m1.rpc('task_create', { p: { title: 'Peer favour', assignee_id: M2 } }); const P2 = r.data?.id
r = await admin.rpc('task_review', { p_ids: [P2], p_action: 'send_back', p_comment: 'Add a due date' }); check('Send back with comment', !r.error && !(await vis(m2, P2)), r)
r = await m1.rpc('task_resubmit', { p_id: P2, p: { due_at: new Date(Date.now() + 864e5).toISOString() } }); check('Assigner edits and resends', !r.error, r)
r = await admin.rpc('task_review', { p_ids: [P2], p_action: 'approve', p_patch: { assignee_id: C3, priority: 'high' } })
check('Edit-and-approve changes the owner', !r.error && (await vis(c3, P2)) && !(await vis(m2, P2)), r)
r = await c3.rpc('task_create', { p: { title: 'Bulk one', assignee_id: A } }); const B1 = r.data?.id
r = await c3.rpc('task_create', { p: { title: 'Bulk two', assignee_id: M2 } }); const B2 = r.data?.id
r = await admin.rpc('task_review', { p_ids: [B1, B2], p_action: 'approve' }); check('Bulk approve', r.data === 2, r)
r = await m1.rpc('task_create', { p: { title: 'Prepare demo list', assignee_id: C1, proof_required: true } }); const T1 = r.data?.id
r = await admin.rpc('task_review', { p_ids: [T1], p_action: 'approve' })
r = await c1.rpc('task_set_status', { p_id: T1, p_status: 'completed', p_text: '' }); check('Proof needed before done', /proof/.test(r.error?.message), r)
r = await c1.rpc('task_set_status', { p_id: T1, p_status: 'completed', p_text: 'sheet link' }); check('With proof it goes for review', !r.error && (await m1.from('tasks').select('status').eq('id', T1).single()).data.status === 'submitted', r)
r = await m1.rpc('task_set_status', { p_id: T1, p_status: 'completed' }); check('Assigner approves proof', !r.error && (await m1.from('tasks').select('status').eq('id', T1).single()).data.status === 'completed', r)
check('Caller 3 cannot see that task', !(await vis(c3, T1)))
r = await c1.rpc('notifications_read'); check('Mark notifications read', !r.error && ((await c1.from('notifications').select('id').is('read_at', null)).data ?? []).length === 0, r)
r = await c1.from('notifications').select('user_id'); check('Only own notifications visible', r.data?.every((x) => x.user_id === C1), r)

console.log('\nWebsite webhook')
r = await anon.rpc('webhook_lead', { p_token: 'nsk_wrong', p: { full_name: 'X', mobile: '9811100001' } }); check('Wrong key refused', Boolean(r.error), r)
r = await m1.rpc('admin_new_webhook_token'); check('Only Admin makes a key', Boolean(r.error), r)
const KEY = (await admin.rpc('admin_new_webhook_token')).data
r = await anon.rpc('webhook_lead', { p_token: KEY, p: { full_name: 'Web Lead', mobile: '+91 98111 00001', course: 'AML & KYC', source: 'Counselling Form' } })
check('Website lead created in New/Assigned', r.data?.status === 'created', r)
r = await anon.rpc('webhook_lead', { p_token: KEY, p: { full_name: 'Web Lead', mobile: '9811100001' } }); check('Repeat enquiry is not a duplicate lead', r.data?.status === 'duplicate', r)
check('Visitor still cannot read leads', ((await anon.from('leads').select('id')).data ?? []).length === 0)

console.log('\nMeetings + note taker')
{ const v = (await svc.from('app_settings').select('value').eq('key', 'note_taker').single()).data.value; await svc.from('app_settings').update({ value: { ...v, provider_connected: true } }).eq('key', 'note_taker') }
await svc.from('worker_state').upsert({ id: 1, heartbeat_at: new Date().toISOString() })     // the free server has checked in
r = await m1.rpc('meeting_create', { p: { title: 'Team daily', link: 'https://meet.google.com/abc-defg-hij', attendees: [C1], series_key: 'daily-8pm', emails: ['guest@example.com'] } }); const MT = r.data
check('Manager adds a meeting with the note taker', !r.error, r)
check('Attendee caller can open it', (await c1.from('meetings').select('id').eq('id', MT)).data?.length === 1)
check('Non-attendee caller cannot open meeting or notes', (await c3.from('meetings').select('id').eq('id', MT)).data?.length === 0 && (await c3.from('meeting_notes').select('meeting_id').eq('meeting_id', MT)).data?.length === 0)
check('Other manager cannot open it', (await m2.from('meetings').select('id').eq('id', MT)).data?.length === 0)
r = await c1.rpc('meeting_remove_bot', { p_id: MT, p_scope: 'this' }); check('Caller cannot remove the note taker', Boolean(r.error), r)
await svc.from('meetings').update({ bot_status: 'recording', status: 'recording' }).eq('id', MT)
await svc.from('meeting_notes').update({ transcript: [{ speaker: 'Test m1', start: 3, text: 'Riya will call the batch list by Friday' }] }).eq('meeting_id', MT)
r = await admin.rpc('meeting_remove_bot', { p_id: MT, p_scope: 'this', p_keep: true }); const mm = (await admin.from('meetings').select('bot_status,status,partial_at').eq('id', MT).single()).data
check('Live remove, keep partial', r.data?.live === true && mm.bot_status === 'removed' && mm.status === 'processing' && mm.partial_at, { r, mm })
r = await svc.from('meeting_bot_commands').select('command').eq('meeting_id', MT); check('Leave command queued for the bot', r.data?.some((x) => x.command === 'leave'), r)
r = await m1.rpc('meeting_create', { p: { title: 'Team daily', link: 'https://meet.google.com/abc-defg-hij', series_key: 'daily-8pm', starts_at: new Date(Date.now() + 864e5).toISOString() } }); const MT2 = r.data
check('Next occurrence still gets the note taker', (await admin.from('meetings').select('bot_status').eq('id', MT2).single()).data.bot_status === 'will_join')
r = await admin.rpc('meeting_remove_bot', { p_id: MT2, p_scope: 'series', p_keep: true })
r = await m1.rpc('meeting_create', { p: { title: 'Team daily', link: 'https://meet.google.com/abc-defg-hij', series_key: 'daily-8pm', starts_at: new Date(Date.now() + 2 * 864e5).toISOString() } })
check('After series remove, new occurrences skip it', (await admin.from('meetings').select('bot_status').eq('id', r.data).single()).data.bot_status === 'removed')
r = await admin.rpc('meeting_add_bot', { p_id: MT2, p_scope: 'series' }); check('Re-add brings it back', (await admin.from('meetings').select('bot_status').eq('id', MT2).single()).data.bot_status === 'will_join', r)
r = await m1.rpc('task_create', { p: { title: 'Call batch list', assignee_id: C1, meeting_id: MT, source_quote: 'Riya will call the batch list by Friday', source_ts: 3 } })
check('Meeting action item waits for review even from Manager→own caller', r.data?.live === false && !(await vis(c1, r.data.id)), r)
r = await admin.rpc('task_create', { p: { title: 'Meeting item by admin', assignee_id: C1, meeting_id: MT } }); check('Even Admin meeting items need approval', r.data?.live === false, r)
r = await m1.rpc('meeting_log_email', { p_id: MT, p_subject: 'x', p_recipients: [], p_content: {}, p_method: 'mail_app', p_status: 'opened' }); check('Manager cannot send notes by default', Boolean(r.error), r)
r = await admin.rpc('meeting_log_email', { p_id: MT, p_subject: 'Meeting notes', p_recipients: [emailOf[C1]], p_content: { summary: true }, p_method: 'mail_app', p_status: 'opened' }); check('Admin send is logged', !r.error && (await c1.from('meeting_emails').select('id').eq('meeting_id', MT)).data?.length === 1, r)
r = await admin.rpc('meeting_remove_bot', { p_id: MT2, p_scope: 'all' }); check('Pause all', (await svc.from('app_settings').select('value').eq('key', 'note_taker').single()).data.value.paused === true, r)
r = await admin.rpc('note_taker_save', { p: { paused: false } }); check('Turn back on', !r.error, r)

console.log('\nTeam visibility, daily updates, WhatsApp, removal')
const wf = async (c) => ((await c.rpc('team_workflow')).data ?? []).map((x) => x.id)
check('Caller sees only own row in workflow', same(await wf(c1), [C1]), await wf(c1))
check('Manager sees own chain + other managers, not other callers', same(await wf(m1), [...(await ids(m1)), M2]) && !(await wf(m1)).includes(C3), await wf(m1))
check('Admin workflow covers everyone', (await wf(admin)).length === 6)
check('Manager still cannot read other manager\'s callers', (await m1.from('users').select('id').eq('id', C3)).data?.length === 0)
r = await admin.rpc('admin_set_whatsapp', { p_id: A, p_number: '9811122233', p_opt_in: true }); check('Admin saves WhatsApp number', !r.error, r)
r = await admin.rpc('admin_set_whatsapp', { p_id: C1, p_number: '98111 22234', p_opt_in: true })
r = await c1.rpc('admin_set_whatsapp', { p_id: C1, p_number: '9811122299', p_opt_in: true }); check('Caller cannot set numbers', Boolean(r.error), r)
r = await c1.rpc('daily_update_submit', { p: { done: '' } }); check('Done today is required', /what you did/.test(r.error?.message ?? ''), r)
r = await c1.rpc('daily_update_submit', { p: { done: 'Called 30 leads, booked 2 demos', blocked: 'Need fee sheet' } }); check('Caller submits daily update', r.data?.first === true && typeof r.data.stats.calls === 'number', r)
check('Admin notified in-app', (await notes(admin)).some((t) => t.includes('Daily update') && t.includes('c1')))
r = await svc.from('whatsapp_messages').select('event_type,number,body').eq('event_type', 'daily_update'); check('Admin WhatsApp queued with numbers + summary', r.data?.length === 1 && r.data[0].number === '+919811122233' && /Calls \d+/.test(r.data[0].body), r.data)
r = await c1.rpc('daily_update_submit', { p: { done: 'Called 31 leads' } }); check('Same-day edit is silent', r.data?.first === false && ((await svc.from('whatsapp_messages').select('id').eq('event_type', 'daily_update')).data ?? []).length === 1, r)
check('Manager sees own caller\'s update', (await m1.from('daily_updates').select('id').eq('user_id', C1)).data?.length === 1)
check('Other caller cannot see it', (await c3.from('daily_updates').select('id').eq('user_id', C1)).data?.length === 0)
r = await admin.rpc('task_create', { p: { title: 'WA task', assignee_id: C1 } }); r = await svc.from('whatsapp_messages').select('body').eq('recipient_user_id', C1).eq('event_type', 'task')
check('Admin-assigned task queues WhatsApp to assignee', r.data?.some((x) => x.body.includes('WA task')), r.data)
r = await c1.rpc('task_create', { p: { title: 'Peer WA', assignee_id: M1 } }); r = await svc.from('whatsapp_messages').select('event_type,recipient_user_id').eq('event_type', 'review')
check('Peer task: review WhatsApp goes to Admin only', r.data?.length >= 1 && r.data.every((x) => x.recipient_user_id === A), r.data)
r = await c1.rpc('wa_claim'); check('Employees cannot touch the WhatsApp queue', Boolean(r.error), r)
check('Only Admin reads the delivery log', ((await c1.from('whatsapp_messages').select('id')).data ?? []).length === 0 && ((await admin.from('whatsapp_messages').select('id')).data ?? []).length > 0)
r = await svc.rpc('wa_claim', { p_limit: 50 }); const first = r.data?.[0]
check('Dispatcher can claim', Array.isArray(r.data), r)
if (first) { await svc.rpc('wa_report', { p_id: first.id, p_ok: false, p_error: 'boom' }); check('Failed send goes to retry', (await svc.from('whatsapp_messages').select('status').eq('id', first.id).single()).data.status === 'retry') }
r = await admin.rpc('admin_removal_check', { p_id: A }); check('Removal check flags self', r.data?.is_self === true, r)
r = await admin.rpc('admin_remove_user', { p_id: A, p_new_owner: M1, p_confirm: 'Test Admin' }); check('Admin cannot remove himself', /yourself/.test(r.error?.message ?? ''), r)
r = await m1.rpc('admin_remove_user', { p_id: C2, p_new_owner: M1, p_confirm: 'Test x' }); check('Manager cannot remove anyone', Boolean(r.error), r)
await admin.rpc('lead_assign', { p_ids: [L2], p_owner: C2 })
r = await admin.rpc('admin_removal_check', { p_id: C2 }); check('Pre-check counts open leads', r.data?.open_leads >= 1, r)
r = await admin.rpc('admin_remove_user', { p_id: C2, p_new_owner: C1, p_confirm: 'wrong' }); check('Wrong name is refused', /exactly/.test(r.error?.message ?? ''), r)
const c2name = (await svc.from('users').select('full_name').eq('id', C2).single()).data.full_name
r = await admin.rpc('admin_remove_user', { p_id: C2, p_new_owner: C1, p_confirm: c2name.toLowerCase() }); check('Remove with reassignment', !r.error && r.data.leads >= 1, r)
check('Leads moved to new owner', (await admin.from('leads').select('owner_id').eq('id', L2).single()).data.owner_id === C1)
r = await svc.from('users').select('full_name,is_active,removed_at').eq('id', C2).single(); check('History kept as "(removed)"', r.data.full_name.endsWith('(removed)') && !r.data.is_active && r.data.removed_at, r.data)
let blocked = false; try { await as(mail('c2')) } catch { blocked = true }; check('Removed person cannot log in', blocked)
check('Removed person gone from pickers', !((await c1.rpc('team_directory')).data ?? []).some((x) => x.id === C2))
r = await svc.from('audit_log').select('changes').eq('action', 'user_removed').eq('entity_id', C2); check('Removal audit-logged with reassignment', r.data?.[0]?.changes?.work_moved_to === 'Test c1 new', r.data)

console.log(`\n${n - failed} of ${n} passed`)
process.exit(failed ? 1 : 0)
