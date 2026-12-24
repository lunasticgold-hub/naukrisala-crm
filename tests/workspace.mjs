// Workspace v2 acceptance tests (PRD §7) against the API, with the seeded hierarchy. Local database only.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_, NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
const opts = { auth: { persistSession: false, autoRefreshToken: false } }
const svc = createClient(URL_, SERVICE, opts), anon = createClient(URL_, ANON, opts)
const PW = 'Test-pass-1234'
let failed = 0, n = 0
const check = (name, ok, info = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 600)}`) }
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
const as = async (email) => { const c = createClient(URL_, ANON, opts); const { error } = await c.auth.signInWithPassword({ email, password: PW }); if (error) throw new Error(email + ': ' + error.message); return c }
const notes = async (c, kind) => ((await c.from('notifications').select('kind,title,body').order('id', { ascending: false })).data ?? []).filter((x) => !kind || x.kind === kind)
const L = (u) => `${u}@login.naukrisala-crm.in`

let r = await anon.rpc('claim_first_admin', { p_code: 'local-test-setup-code', p_full_name: 'Abhigyan Rai', p_email: 'founder@test.naukrisala.in', p_password: PW })
if (r.error) throw new Error(r.error.message + ' (start from an empty database)')
const caller = (await svc.from('users').select('id').eq('role', 'admin').single()).data.id
// An older caller with no department, like "a q" live, and one lead each for the calling test.
const old = (await svc.auth.admin.createUser({ email: L('aq'), password: PW, email_confirm: true })).data.user.id
await svc.from('users').insert({ id: old, full_name: 'A Q', email: L('aq'), role: 'caller', manager_id: caller, must_change_password: false })
sql('select app.seed_workspace()')
const U = Object.fromEntries(((await svc.from('users').select('id,email,full_name')).data ?? []).map((u) => [u.email.split('@')[0], u.id]))
for (const k of ['tanisha', 'vandana', 'sneha', 'divyanka', 'kushagra']) { await svc.auth.admin.updateUserById(U[k], { password: PW }); await svc.from('users').update({ must_change_password: false }).eq('id', U[k]) }
const A = caller
const admin = await as('founder@test.naukrisala.in'), tan = await as(L('tanisha')), van = await as(L('vandana')), sne = await as(L('sneha')), div = await as(L('divyanka')), kus = await as(L('kushagra')), aq = await as(L('aq'))

console.log('\nSeeded hierarchy')
check('Five people seeded with logins + Admin + old caller', Object.keys(U).length === 7, Object.keys(U))
const lines = (await admin.from('reporting_lines').select('user_id,manager_id,line_type,is_primary')).data ?? []
const mgrs = (id) => lines.filter((l) => l.user_id === id && l.line_type === 'solid').map((l) => l.manager_id).sort()
check('Tanisha → Abhigyan', JSON.stringify(mgrs(U.tanisha)) === JSON.stringify([A]))
check('Vandana → Tanisha', JSON.stringify(mgrs(U.vandana)) === JSON.stringify([U.tanisha]))
check('Sneha → Abhigyan AND Tanisha (dual)', JSON.stringify(mgrs(U.sneha)) === JSON.stringify([A, U.tanisha].sort()))
check('Divyanka → Abhigyan AND Tanisha (dual)', JSON.stringify(mgrs(U.divyanka)) === JSON.stringify([A, U.tanisha].sort()))
check('Kushagra → Abhigyan', JSON.stringify(mgrs(U.kushagra)) === JSON.stringify([A]))
r = await admin.from('org_placeholders').select('label,status'); check('Planned roles + Placement TBC on the chart', r.data?.length === 3 && r.data.some((x) => x.status === 'tbc' && /Placement/.test(x.label)), r.data)
r = await tan.from('departments').select('id,lead_user_id'); check('9 departments, Placement has no owner', r.data?.length === 9 && r.data.find((d) => d.id === 'placement').lead_user_id === null, r.data)
check('Old caller kept in Calling & Admissions', sql(`select count(*) from user_departments where user_id='${old}' and department_id='calling'`) === '1')

console.log('\nTeam sections: Admin and Manager see everyone, members see only themselves')
r = await div.rpc('team_directory'); check('Divyanka gets names only (for assigning), no titles or departments of others', r.data?.length === 7 && r.data.filter((x) => x.id !== U.divyanka).every((x) => x.title === null && !x.departments.length), r.data)
r = await div.rpc('team_progress'); check('Divyanka sees only her own progress', r.data?.length === 1 && r.data[0].id === U.divyanka, r)
r = await tan.rpc('team_progress'); check('Tanisha sees everyone\'s progress', r.data?.length === 7 && r.data.every((x) => 'rag' in x), r.error)
r = await div.rpc('person_card', { p_id: U.tanisha }); check('Divyanka cannot open Tanisha\'s card', r.data === null, r.data)
r = await tan.rpc('person_card', { p_id: A }); check('Person card visible, contacts hidden', r.data?.full_name === 'Abhigyan Rai' && r.data.contact === null, r.data)
r = await tan.rpc('person_card', { p_id: U.sneha }); check('Tanisha (dual manager) sees Sneha\'s contact block', r.data?.contact !== null && r.data.can_manage === true, r.data)
r = await div.from('users').select('id,phone'); check('Divyanka cannot read others\' user rows (phone)', r.data?.length === 1, r.data)
await svc.from('leads').insert([{ full_name: 'Lead One', mobile: '+919000000001', owner_id: old }, { full_name: 'Lead Two', mobile: '+919000000002', owner_id: null }])
r = await div.from('leads').select('id,mobile'); check('Divyanka cannot see lead phone numbers', r.data?.length === 0, r.data)
r = await aq.from('leads').select('id'); check('Calling member still sees own leads', r.data?.length === 1, r.data)
r = await tan.from('leads').select('id'); check('Manager does not see unassigned leads', !r.error && !r.data.some((l) => l.id === sql(`select id from leads where full_name='Lead Two'`)), r.data)

console.log('\nTasks: assign, update, comment, progress, private')
r = await admin.rpc('task_create', { p: { title: 'Design Batch 9 reel cover', assignee_id: U.divyanka, priority: 'high', due_at: new Date(Date.now() + 36e5).toISOString() } })
check('Admin task is live at once', r.data?.live === true, r); const T1 = r.data.id
r = await sne.rpc('task_create', { p: { title: 'Divyanka: carousel for launch', assignee_id: U.divyanka } }); check('Member → other member waits for Admin review', r.data?.live === false, r)
r = await div.from('tasks').select('department_id').eq('id', T1).single(); check('Task lands in her department (Social)', r.data?.department_id === 'social', r.data)
r = await div.rpc('task_set_status', { p_id: T1, p_status: 'in_progress' }); check('Divyanka starts her task', !r.error, r)
r = await div.rpc('task_set_progress', { p_id: T1, p_percent: 60 }); check('Divyanka logs 60% progress', !r.error, r)
r = await div.rpc('task_comment_add', { p_task: T1, p_body: '@Kushagra can you share the batch photos?', p_mentions: [U.kushagra], p_link: 'https://drive.google.com/x' }); check('Comment with mention + link', typeof r.data === 'number', r)
check('Kushagra notified of the mention', (await notes(kus, 'mention')).length === 1)
r = await kus.from('tasks').select('id').eq('id', T1); check('Mentioned person can open the task', r.data?.length === 1, r)
r = await admin.from('tasks').select('progress_percent,status').eq('id', T1).single(); check('Abhigyan sees the update', r.data?.progress_percent === 60 && r.data.status === 'in_progress', r.data)
r = await tan.from('tasks').select('progress_percent').eq('id', T1).single(); check('Tanisha (dual manager) sees the update', r.data?.progress_percent === 60, r)
r = await van.from('tasks').select('id').eq('id', T1); check('Vandana cannot open Divyanka\'s task in full', r.data?.length === 0, r)
r = await van.rpc('team_board', {}); check('…and it is not on her board either (other department)', !r.data?.some((t) => t.id === T1), r.data)
r = await tan.rpc('team_board', {}); check('Tanisha sees it on the team board', r.data?.some((t) => t.id === T1 && t.status === 'in_progress'), r.data)
r = await van.rpc('task_comment_add', { p_task: T1, p_body: 'hi' }); check('Vandana cannot comment on it', Boolean(r.error), r)
r = await admin.rpc('task_create', { p: { title: 'Reconcile fee payments', assignee_id: U.sneha, department_id: 'finance' } }); const FIN = r.data?.id
r = await admin.from('tasks').select('is_private').eq('id', FIN).single(); check('Finance task is private by default', r.data?.is_private === true, r.data)
r = await tan.from('tasks').select('id').eq('id', FIN); check('Private Finance task hidden from Sneha\'s manager', r.data?.length === 0, r)
r = await tan.rpc('team_board', {}); check('…and from the team board', !r.data?.some((t) => t.id === FIN), r.data?.length)
r = await sne.from('tasks').select('id').eq('id', FIN); check('Assignee sees her private task', r.data?.length === 1)
r = await tan.rpc('team_progress'); check('Counts still include it', r.data?.find((x) => x.id === U.sneha)?.open_tasks === 1, r.data?.find((x) => x.id === U.sneha))
r = await kus.rpc('task_set_status', { p_id: T1, p_status: 'completed' }); check('Mentioned person cannot change status', Boolean(r.error), r)

console.log('\nAdmin: Everyone\'s Progress + RAG')
const past = (h) => new Date(Date.now() - h * 36e5).toISOString()
for (const t of ['Ticket 1', 'Ticket 2', 'Ticket 3']) await admin.rpc('task_create', { p: { title: t, assignee_id: U.kushagra, due_at: past(30) } })
r = await admin.rpc('task_create', { p: { title: 'Shortlist 5 tutors', assignee_id: U.vandana, due_at: past(1) } }); await van.rpc('task_set_status', { p_id: r.data.id, p_status: 'completed' })
await van.rpc('daily_update_submit', { p: { done: 'Shortlisted 5 tutor profiles', kpis: {} } })
const prog = Object.fromEntries(((await admin.rpc('team_progress')).data ?? []).map((x) => [x.id, x]))
check('Kushagra red: 3 overdue', prog[U.kushagra].rag === 'red' && prog[U.kushagra].overdue === 3, prog[U.kushagra])
check('Vandana: done 1 of 1 due, 100%', prog[U.vandana].pct === 100 && prog[U.vandana].done === 1, prog[U.vandana])
check('Workload weights priorities', prog[U.divyanka].workload === 3, prog[U.divyanka])
check('Update status known per person', prog[U.vandana].update_today === true && prog[U.sneha].update_today === false)
const chain = lines.filter((l) => l.manager_id === U.tanisha && l.line_type === 'solid').map((l) => l.user_id).sort()
check("Tanisha's chain = Vandana + dual Sneha/Divyanka", JSON.stringify(chain) === JSON.stringify([U.vandana, U.sneha, U.divyanka].sort()), chain)
r = await admin.rpc('update_calendar', { p_user: U.vandana, p_days: 7 }); check('Streak calendar returns days', r.data?.length === 7 && r.data.at(-1).state === 'on_time', r.data)

console.log('\nDaily update for every department, dual-manager notice once')
await svc.from('notifications').delete().neq('id', 0)
const kp = (await div.rpc('department_kpis', { p_dept: 'social' })).data
const posts = kp.find((k) => k.name === 'Posts published')
r = await div.rpc('daily_update_submit', { p: { done: 'Edited 2 reels, posted 3 times', kpis: { [posts.id]: '3' } } }); check('Divyanka submits with her department numbers', r.data?.first === true, r)
r = await div.rpc('department_kpis', { p_dept: 'social' }); check('Social KPI counts the 3 posts', r.data?.find((k) => k.id === posts.id)?.value === 3, r.data)
check('Admin notified', (await notes(admin, 'daily_update')).length === 1)
check('Tanisha notified once', (await notes(tan, 'daily_update_team')).length === 1)
r = await div.rpc('daily_update_submit', { p: { done: 'x', kpis: { [posts.id]: 'three' } } }); check('KPI must be a number', /must be a number/.test(r.error?.message ?? ''), r)

console.log('\nAnnouncements, feedback, goals')
r = await admin.rpc('announcement_post', { p: { title: 'Demo week starts 7 Jan', body: 'All hands on deck.', pin_days: 14 } }); check('Admin pins an announcement', !r.error, r)
check('Everyone notified', (await notes(kus, 'announcement')).length === 1)
r = await div.rpc('announcement_post', { p: { title: 'Party', body: '' } }); check('Member cannot post to everyone', Boolean(r.error), r)
r = await div.rpc('announcement_post', { p: { title: 'New brand fonts', department_id: 'social' } }); check('Department lead posts to her department', !r.error, r)
r = await tan.rpc('feedback_add', { p_user: U.sneha, p_body: 'Great launch plan, add dates.' }); check('Manager adds private feedback', !r.error, r)
check('Sneha sees it', (await sne.from('person_feedback').select('id')).data?.length === 1)
check('Divyanka does not', (await div.from('person_feedback').select('id')).data?.length === 0)
r = await tan.rpc('goal_save', { p: { user_id: U.vandana, title: 'Interviews this week', target: 10 } }); check('Manager sets a weekly goal', !r.error, r)
const G = r.data
r = await van.rpc('goal_update', { p_id: G, p_actual: 4, p_proof: 'https://sheet.example/x' }); check('Member updates her goal', !r.error, r)
r = await div.rpc('goals_list', { p_user: U.vandana }); check('Divyanka cannot see Vandana\'s goal', r.data?.length === 0, r.data)
r = await tan.rpc('goals_list', { p_user: U.vandana }); check('Goal progress 40% visible to her manager', r.data?.[0]?.pct === 40, r.data)
r = await div.rpc('goal_save', { p: { user_id: U.vandana, title: 'x', target: 1 } }); check('Member cannot set goals', Boolean(r.error), r)

console.log('\nBrain')
const pages = (await admin.from('brain_pages').select('id,title,status')).data
check('8 seed pages as drafts for Admin', pages.length === 8 && pages.every((p) => p.status === 'draft'), pages.map((p) => p.status))
const script = pages.find((p) => /Calling script/.test(p.title))
r = await div.rpc('brain_search', { p_q: 'demo script' }); check('Drafts hidden from members', !r.data?.some((p) => p.id === script.id), r.data)
r = await admin.rpc('brain_set_status', { p_id: script.id, p_status: 'published' }); check('Admin publishes', !r.error, r)
r = await div.rpc('brain_search', { p_q: 'demo script' }); check('Search "demo script" finds the calling script', r.data?.[0]?.id === script.id && /\[\[/.test(r.data[0].snippet), r.data?.[0])
r = await div.rpc('brain_search', { p_q: 'objecti' }); check('Prefix search works', r.data?.some((p) => p.id === script.id), r.data)
r = await div.rpc('brain_ask', { p_q: 'how do I book a demo?' }); check('Ask Brain without free server → search only, labelled', r.data?.status === 'search_only' && r.data.ai === false, r)
r = await div.rpc('brain_ask', { p_q: 'what is the leave policy for zebras' }); check('No match → honest no-answer, logged', r.data?.status === 'no_answer', r)
r = await tan.from('brain_questions').select('question,status').eq('status', 'no_answer'); check('Manager sees unanswered questions', r.data?.length === 1, r.data)
r = await div.from('brain_questions').select('id'); check('Member sees only her own questions', r.data?.length === 2)
const v1 = (await div.from('brain_pages').select('version,body').eq('id', script.id).single()).data
r = await div.rpc('brain_save', { p: { id: script.id, title: 'Calling script: first call and demo booking', body: v1.body + '\nNEW LINE', base_version: v1.version, change_note: 'Add a line' } })
check('Member edit becomes a suggestion', r.data?.status === 'proposed', r)
check('Tanisha (Calling lead) notified', (await notes(tan, 'brain')).length >= 1)
const prop = (await tan.from('brain_versions').select('id,status').eq('page_id', script.id).eq('status', 'proposed')).data?.[0]
r = await tan.rpc('brain_decide', { p_version: prop.id, p_accept: true }); check('Department lead publishes the edit', !r.error, r)
const v2 = (await div.from('brain_pages').select('version,body').eq('id', script.id).single()).data
check('New version live', v2.version === v1.version + 1 && v2.body.endsWith('NEW LINE'), v2.version)
r = await admin.rpc('brain_save', { p: { id: script.id, title: 'Stale title', body: 'stale', base_version: v1.version } }); check('Stale edit refused (no silent overwrite)', r.error?.hint === 'conflict', r)
r = await admin.rpc('brain_restore', { p_page: script.id, p_version: v1.version }); check('Restore old version', !r.error, r)
const v3 = (await div.from('brain_pages').select('version,body').eq('id', script.id).single()).data
check('Restored as a new version', v3.version === v2.version + 1 && v3.body === v1.body)
r = await div.from('brain_versions').select('version').eq('page_id', script.id).in('status', ['saved', 'accepted']); check('History visible to readers', r.data?.length === 3, r.data)
r = await div.rpc('brain_save', { p: { title: 'Reel SOP', body: 'Hook in 2s', section: 'social', page_type: 'sop', publish: true } }); check('Department lead publishes in her section', r.data?.status === 'published', r)
r = await kus.rpc('brain_save', { p: { title: 'Social secret', body: 'x', section: 'social', publish: true } }); check('Others create drafts only', r.data?.status === 'draft', r)
r = await kus.rpc('brain_save', { p: { title: 'Money', body: 'x', section: 'finance' } }); check('Finance section is Admin-only', Boolean(r.error), r)
r = await admin.rpc('task_set_meta', { p_id: T1, p: { brain_page_id: script.id } }); check('Task links a Brain page', !r.error, r)
// Ask Brain with the free server online: answers only with valid citations
const tok = (await admin.rpc('admin_new_worker_token')).data
await svc.from('worker_state').upsert({ id: 1, heartbeat_at: new Date().toISOString() })
r = await div.rpc('brain_ask', { p_q: 'demo script objections' }); check('With free server online → queued for local AI', r.data?.status === 'queued', r); const Q = r.data.id
r = await anon.rpc('worker_ask_claim', { p_token: 'wrong' }); check('Wrong worker key refused', Boolean(r.error))
r = await anon.rpc('worker_ask_claim', { p_token: tok }); check('Worker gets question + context pages', r.data?.id === Q && r.data.pages.length >= 1, r.data)
await anon.rpc('worker_ask_result', { p_token: tok, p_id: Q, p_answered: true, p_answer: 'Made up', p_cited: ['00000000-0000-0000-0000-000000000000'] })
r = await div.from('brain_questions').select('status').eq('id', Q).single(); check('Answer citing a page it was not given → no answer', r.data?.status === 'no_answer', r.data)
r = await div.rpc('brain_ask', { p_q: 'demo script objections' }); const Q2 = r.data.id
const ctx = (await anon.rpc('worker_ask_claim', { p_token: tok })).data
await anon.rpc('worker_ask_result', { p_token: tok, p_id: Q2, p_answered: true, p_answer: 'Offer the free demo first.', p_cited: [ctx.pages[0].id] })
r = await div.from('brain_questions').select('status,cited_ids').eq('id', Q2).single(); check('Cited answer accepted', r.data?.status === 'answered' && r.data.cited_ids.length === 1, r.data)
// Note taker → Brain
{ const ev = { event_id: 'ev-1', title: 'From Google Calendar', link: 'https://meet.google.com/abc-defg-hij', platform: 'google_meet', starts_at: new Date(Date.now() + 864e5).toISOString(), team_emails: ['tanisha@login.naukrisala-crm.in'], emails: [] }
  r = await admin.rpc('meeting_from_calendar', { p: ev }); const twice = await admin.rpc('meeting_from_calendar', { p: ev }); check('A Google Calendar event becomes one meeting, with the team member in it', !r.error && r.data === twice.data && sql(`select count(*) from meeting_attendees where meeting_id='${r.data}'`) === '2', r); await admin.rpc('meeting_delete', { p_id: r.data, p_what: 'meeting' }) }
r = await admin.rpc('meeting_create', { p: { title: 'Ops sync', attendees: [U.tanisha] } }); const MT = r.data
await svc.from('meeting_notes').update({ summary: 'Agreed the demo week plan', decisions: ['Kushagra owns attendance'] }).eq('meeting_id', MT)
r = await admin.rpc('brain_from_meeting', { p_meeting: MT }); check('Meeting notes saved to Brain in one tap', typeof r.data === 'string', r)
r = await div.from('brain_pages').select('section,status,body').eq('id', r.data).single(); check('…published in Meeting Notes', r.data?.section === 'meetings' && r.data.status === 'published' && /Kushagra owns attendance/.test(r.data.body), r.data)

console.log('\nOnboarding from Brain "Start here"')
const onb = pages.find((p) => /onboarding checklist/.test(p.title))
await admin.rpc('brain_set_status', { p_id: onb.id, p_status: 'published' })
const NEW = (await admin.rpc('admin_add_user', { p_email: L('newbie'), p_password: PW, p_full_name: 'New Bie', p_phone: null, p_role: 'caller', p_manager_id: U.tanisha, p_calls: 40, p_connects: 15, p_demos: 3, p_tasks: 10 })).data
r = await admin.rpc('admin_set_profile', { p_id: NEW, p: { title: 'Admissions caller', departments: ['calling'] } }); check('Admin sets department', !r.error, r)
r = await svc.from('tasks').select('title,brain_page_id').eq('assignee_id', NEW); check('Start-here reading tasks auto-assigned', r.data?.length >= 1 && r.data.every((t) => t.brain_page_id), r.data)

console.log('\nOrg chart edits (Admin only, audit-logged)')
r = await admin.rpc('admin_set_lines', { p_id: U.kushagra, p_lines: [{ manager_id: U.tanisha, type: 'dotted' }] }); check('Admin adds a dotted line', !r.error, r)
check('Line saved', (await tan.from('reporting_lines').select('id').eq('user_id', U.kushagra).eq('line_type', 'dotted')).data?.length === 1)
check('Change audit-logged', sql(`select count(*) from audit_log where action='reporting_lines_changed' and entity_id='${U.kushagra}'`) === '1')
r = await tan.rpc('admin_set_lines', { p_id: U.kushagra, p_lines: [] }); check('Manager cannot edit lines', Boolean(r.error), r)
r = await admin.rpc('admin_set_lines', { p_id: U.tanisha, p_lines: [{ manager_id: U.sneha, type: 'solid' }] }); check('Member cannot be a second manager', Boolean(r.error), r)
r = await admin.rpc('admin_set_lines', { p_id: U.tanisha, p_lines: [{ manager_id: U.vandana, type: 'dotted' }] }); check('Loops refused', /loop/.test(r.error?.message ?? ''), r)

console.log('\nBlocked over 24h escalates to both managers + Admin, once')
r = await admin.rpc('task_create', { p: { title: 'Launch landing page', assignee_id: U.sneha } }); const TB = r.data.id
await sne.rpc('task_set_status', { p_id: TB, p_status: 'blocked', p_text: 'Waiting for copy' })
await svc.from('tasks').update({ blocked_at: past(25) }).eq('id', TB)
await svc.from('notifications').delete().neq('id', 0)
sql('select app.workspace_tick()'); sql('select app.workspace_tick()')
check('Abhigyan escalated once', (await notes(admin, 'blocked_escalation')).length === 1)
check('Tanisha escalated once', (await notes(tan, 'blocked_escalation')).length === 1)

console.log('\nSchedule a call with Abhigyan')
const fp = (await sne.rpc('founder_public')).data
check('Default windows: Mon–Sat 15:00–17:30 + 21:00–23:30, Sunday off', JSON.stringify(fp.windows['1']) === '[["15:00","17:30"],["21:00","23:30"]]' && fp.windows['7'].length === 0, fp.windows)
let slots = (await sne.rpc('founder_slots', { p_days: 14 })).data
check('Slots offered, none on Sunday, all 30 min', slots.length > 10 && slots.every((s) => new Date(s.starts_at).getUTCDay() !== 0 || new Date(new Date(s.starts_at).getTime() + 330 * 6e4).getUTCDay() !== 0) && slots.every((s) => new Date(s.ends_at) - new Date(s.starts_at) === 18e5), slots.length)
check('Minimum 2 hours notice', slots.every((s) => new Date(s.starts_at) > Date.now() + 2 * 36e5 - 6e4))
const S1 = slots[0].starts_at
r = await sne.rpc('founder_call_book', { p: { starts_at: S1, topic_type: 'decision', agenda: 'short' } }); check('Agenda of at least 20 characters required', r.error?.hint === 'agenda', r)
await svc.from('notifications').delete().neq('id', 0)
r = await sne.rpc('founder_call_book', { p: { starts_at: S1, topic_type: 'decision', agenda: 'Need a decision on the launch campaign budget split.', note_taker_on: true } })
check('Sneha books → confirmed at once (auto mode)', r.data?.status === 'confirmed' && r.data.meeting_id, r); const C1 = r.data.id, MID = r.data.meeting_id
check('Abhigyan notified (in-app; WhatsApp queued if number set)', (await notes(admin, 'founder_call')).some((x) => /Sneha booked a call/.test(x.title)))
check('Sneha gets her confirmation', (await notes(sne, 'founder_call')).some((x) => /confirmed/.test(x.title)))
r = await sne.from('meetings').select('id,starts_at').eq('id', MID).single(); check('Meeting page created for the call', r.data?.id === MID, r)
slots = (await div.rpc('founder_slots', { p_days: 14 })).data
check('Slot disappears for others', !slots.some((s) => s.starts_at === S1))
r = await div.rpc('founder_call_book', { p: { starts_at: S1, topic_type: 'help', agenda: 'I am blocked on the brand kit approvals.' } }); check('Same slot cannot be double-booked', r.error?.hint === 'slot', r)
r = await svc.from('founder_calls').insert({ member_id: U.divyanka, admin_id: A, starts_at: S1, ends_at: new Date(new Date(S1).getTime() + 18e5).toISOString(), topic_type: 'help', agenda: 'Racing past the checks directly here', status: 'confirmed' })
check('Database itself blocks overlapping calls', Boolean(r.error), r.error?.message)
r = await div.from('founder_calls').select('id'); check('Members see only their own calls', r.data?.length === 0)
const S2 = slots[1].starts_at
r = await sne.rpc('founder_call_book', { p: { starts_at: S2, topic_type: 'update', agenda: 'Weekly marketing numbers and next steps.' } }); const C2 = r.data?.id
r = await sne.rpc('founder_call_book', { p: { starts_at: slots[3].starts_at, topic_type: 'idea', agenda: 'One more idea for the next campaign plan.' } }); check('Max 2 upcoming calls per member', /already have 2/.test(r.error?.message ?? ''), r)
await svc.from('notifications').delete().neq('id', 0)
r = await sne.rpc('founder_call_reschedule', { p_id: C2, p_starts_at: slots[4].starts_at, p_reason: 'Clash with a shoot' }); check('Reschedule to another free slot', !r.error, r)
check('Abhigyan told about the move', (await notes(admin, 'founder_call')).some((x) => /moved/.test(x.title)))
r = await admin.rpc('founder_call_cancel', { p_id: C2 }); check('Admin must give a reason to cancel', r.error?.hint === 'reason', r)
r = await admin.rpc('founder_call_cancel', { p_id: C2, p_reason: 'Travelling' }); check('Admin cancels with reason', !r.error, r)
check('Slot released', (await div.rpc('founder_slots', { p_days: 14 })).data.some((s) => s.starts_at === slots[4].starts_at))
// Reminders
await svc.from('founder_calls').update({ starts_at: new Date(Date.now() + 50 * 6e4).toISOString(), ends_at: new Date(Date.now() + 80 * 6e4).toISOString() }).eq('id', C1)
await svc.from('notifications').delete().neq('id', 0)
sql('select app.workspace_tick()')
check('1-hour reminder to both', (await notes(admin, 'founder_call_reminder')).length === 1 && (await notes(sne, 'founder_call_reminder')).length === 1)
await svc.from('founder_calls').update({ starts_at: new Date(Date.now() + 8 * 6e4).toISOString(), ends_at: new Date(Date.now() + 38 * 6e4).toISOString() }).eq('id', C1)
sql('select app.workspace_tick()'); sql('select app.workspace_tick()')
check('10-minute reminder to both, once', (await notes(admin, 'founder_call_reminder')).length === 2 && (await notes(sne, 'founder_call_reminder')).length === 2)
// After the call
await svc.from('founder_calls').update({ starts_at: past(1), ends_at: past(0.5) }).eq('id', C1)
r = await sne.rpc('founder_call_outcome', { p_id: C1, p_type: 'decision', p_text: 'Go 60/40 Meta/Google for January.' }); check('Outcome captured', !r.error, r)
r = await admin.from('founder_calls').select('status,outcome').eq('id', C1).single(); check('Call completed with outcome', r.data?.status === 'completed', r.data)
r = await admin.rpc('task_create', { p: { title: 'Split budget 60/40', assignee_id: U.sneha, description: 'From call' } }); check('Admin follow-up task is live', r.data?.live === true, r)
// Approve-first mode
r = await admin.rpc('founder_settings_save', { p: { ...fp, approval: 'approve' } }); check('Admin switches to approve-first', !r.error, r)
r = await div.rpc('founder_call_book', { p: { starts_at: slots[5].starts_at, topic_type: 'help', agenda: 'Need approval on the new reel series format.' } }); check('Booking waits for approval', r.data?.status === 'pending', r)
r = await admin.rpc('founder_call_decide', { p_id: r.data.id, p_approve: true }); check('Admin approves → confirmed with meeting', Boolean(r.data?.meeting_id), r)
r = await admin.rpc('founder_settings_save', { p: { ...fp, windows: { ...fp.windows, 1: [['18:00', '17:00']] } } }); check('Bad window refused', r.error?.hint === 'windows', r)
r = await div.rpc('founder_settings_save', { p: fp }); check('Members cannot change availability', Boolean(r.error), r)
r = await admin.rpc('founder_call_book', { p: { starts_at: slots[6].starts_at, topic_type: 'update', agenda: 'Abhigyan booking himself here' } }); check('Abhigyan cannot book himself', Boolean(r.error), r)

console.log(`\n${n - failed} of ${n} passed`)
process.exit(failed ? 1 : 0)
