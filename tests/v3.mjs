// Delete/Trash, role visibility, call comments and Brain caps, checked against the database API. Local database only. Run after tests/workspace.mjs.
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
const admin = await as('founder@test.naukrisala.in'), tan = await as(L('tanisha')), div = await as(L('divyanka')), aq = await as(L('aq')), anon = createClient(URL_, ANON, opts)
const U = Object.fromEntries((await admin.from('users').select('id,email')).data.map((u) => [u.email.split('@')[0], u.id]))
const count = async (c, t, f = (q) => q) => (await f(c.from(t).select('*', { count: 'exact', head: true }))).count
const err = (x) => x.error?.message ?? ''

console.log('\nSample data')
sql(`update public.app_settings set value='false' where key='auto_assign'`)
await admin.rpc('admin_sample_leads', { p_add: true })
const real = (await admin.rpc('lead_create', { p: { full_name: 'Real Riya', mobile: '9811111111', owner_id: U.aq, source: 'Manual', course: 'AML & KYC' } })).data
r = await admin.rpc('task_create', { p: { title: '[Sample] check this', assignee_id: U.aq } }); check('Task named [Sample] is marked as sample by itself', sql(`select is_sample from tasks where id='${r.data.id}'`) === 't')
check('Its notification is marked too', Number(sql(`select count(*) from notifications where is_sample`)) > 0)
const before = { leads: await count(admin, 'leads', (q) => q.eq('is_sample', false)), tasks: await count(admin, 'tasks', (q) => q.eq('is_sample', false)) }
r = await admin.rpc('admin_sample_preview'); const prev = r.data; check('Preview counts first', prev.leads === 15 && prev.tasks > 0 && prev.notifications > 0, r)
r = await tan.rpc('admin_sample_delete'); check('Tanisha cannot run sample cleanup', Boolean(r.error))
r = await admin.rpc('admin_sample_delete'); check('Admin deletes all sample data in one call', !r.error && r.data.leads === prev.leads && r.data.notifications === prev.notifications, r)
r = await admin.rpc('admin_sample_preview'); check('Nothing sample left', Object.values(r.data).every((x) => x === 0), r.data)
check('Real records untouched', (await count(admin, 'leads')) === before.leads && (await count(admin, 'tasks')) === before.tasks)
check('Every delete is in the audit log', Number(sql(`select count(*) from audit_log where action='moved_to_trash' and (changes->>'sample')::boolean`)) >= prev.leads + 1)
let items = (await admin.rpc('trash_list')).data; const sLead = items.find((i) => i.kind === 'lead')
r = await admin.rpc('trash_restore', { p_ids: [sLead.id] }); check('A sample lead can be restored', !r.error && (await count(admin, 'leads', (q) => q.eq('is_sample', true))) === 1, r)
check('Its timeline came back', Number(sql(`select count(*) from activities a join leads l on l.id=a.lead_id where l.is_sample`)) > 0)

console.log('\nCall comments')
const next = new Date(Date.now() + 864e5).toISOString()
for (const [o, extra] of [['not_interested', { p_reason: 'Fee too high' }], ['call_later', { p_next: next }], ['already_enrolled', {}], ['converted', {}]]) { r = await aq.rpc('call_log', { p_lead: real, p_outcome: o, p_duration: 0, p_note: '  ', p_next: null, ...extra }); check(`${o}: blocked without a comment, in plain words`, r.error?.hint === 'note' && /Add a comment/.test(err(r)), r) }
r = await aq.rpc('call_log', { p_lead: real, p_outcome: 'connected', p_duration: 40, p_note: '', p_next: null }); check('Connected saves without a comment', !r.error, r)
r = await aq.rpc('call_log', { p_lead: real, p_outcome: 'call_later', p_duration: 65, p_note: 'Fee concern, father decides Sunday', p_next: next }); check('Call later with comment saves', !r.error, r)
const call = r.data.call_id
const tl = async () => (await aq.from('activities').select('summary,actor_name').eq('lead_id', real).eq('kind', 'call').order('id', { ascending: false }).limit(1)).data[0]
check('On the timeline with caller name', /father decides Sunday/.test((await tl()).summary) && (await tl()).actor_name === 'A Q', await tl())
r = await aq.rpc('lead_comment_search', { p_q: 'FATHER decides' }); check('Lead found by comment text', r.data?.some((x) => x.lead_id === real), r)
r = await div.rpc('lead_comment_search', { p_q: 'father decides' }); check('Not found by someone who cannot see the lead', r.data?.length === 0, r)
r = await aq.rpc('call_comment_edit', { p_call: call, p_text: 'Father decides on Monday' }); check('Caller edits own comment', !r.error, r)
r = await aq.from('calls').select('note,comment_edited_at').eq('id', call).single(); check('Edited marker + timeline updated', r.data.note === 'Father decides on Monday' && r.data.comment_edited_at && /Monday/.test((await tl()).summary), r)
r = await admin.rpc('call_comment_edit', { p_call: call, p_text: 'x' }); check('Nobody else can edit it, not even Admin', Boolean(r.error))
r = await aq.rpc('call_comment_edit', { p_call: call, p_text: '' }); check('A required comment cannot be emptied', Boolean(r.error))
sql(`set session_replication_role=replica; update calls set created_at=now()-interval '25 hours' where id='${call}'`)
r = await aq.rpc('call_comment_edit', { p_call: call, p_text: 'late' }); check('Locked after 24 hours', /24 hours/.test(err(r)), r)

console.log('\nDelete and Trash')
r = await aq.rpc('trash_delete', { p_kind: 'lead', p_ids: [real] }); check('Member cannot delete a lead', Boolean(r.error))
r = await admin.rpc('trash_preview', { p_kind: 'lead', p_ids: [real] }); const pv = r.data; check('Lead delete warns about linked records', pv.calls === 2 && pv.tasks >= 1, pv)
const acts = Number(sql(`select count(*) from activities where lead_id='${real}'`)), snap = sql(`select md5(string_agg(t::text, '|' order by t.id)) from (select * from calls where lead_id='${real}') t`)
r = await admin.rpc('trash_delete', { p_kind: 'lead', p_ids: [real] }); check('Lead goes to Trash with its calls and tasks', r.data === 1 && sql(`select (select count(*) from leads where id='${real}')+(select count(*) from calls where lead_id='${real}')+(select count(*) from tasks where lead_id='${real}')`) === '0', r)
items = (await admin.rpc('trash_list')).data; let it = items.find((i) => i.title === 'Real Riya')
r = await aq.rpc('trash_list'); check('Member does not see others\' deleted items', !r.data?.some((i) => i.title === 'Real Riya'), r.data)
r = await aq.rpc('trash_restore', { p_ids: [it.id] }); check('…and cannot restore them', Boolean(r.error))
r = await aq.from('trash_items').select('*'); check('Trash table is not readable directly', Boolean(r.error) || !r.data?.length, r)
r = await admin.rpc('trash_restore', { p_ids: [it.id] }); check('Restore works', !r.error, r)
check('Lead, calls, tasks and timeline are exactly as before', sql(`select md5(string_agg(t::text, '|' order by t.id)) from (select * from calls where lead_id='${real}') t`) === snap && Number(sql(`select count(*) from activities where lead_id='${real}'`)) === acts + 1 && Number(sql(`select count(*) from tasks where lead_id='${real}'`)) === pv.tasks)
await admin.rpc('trash_delete', { p_kind: 'lead', p_ids: [real] }); await admin.rpc('lead_create', { p: { full_name: 'Other', mobile: '9811111111', source: 'Manual' } }); it = (await admin.rpc('trash_list')).data.find((i) => i.title === 'Real Riya')
r = await admin.rpc('trash_restore', { p_ids: [it.id] }); check('Same mobile added again → clear message, nothing lost', /same mobile/.test(err(r)) && Number(sql(`select count(*) from trash_items where id='${it.id}'`)) === 1, r)
const tl2 = (await admin.rpc('lead_create', { p: { full_name: 'Team lead', mobile: '9822222222', owner_id: U.vandana, source: 'Manual' } })).data
const un = (await admin.rpc('lead_create', { p: { full_name: 'Kush lead', mobile: '9833333333', source: 'Manual' } })).data
sql(`update leads set owner_id='${U.kushagra}' where id='${un}'`)
r = await tan.rpc('trash_delete', { p_kind: 'lead', p_ids: [tl2] }); check('Tanisha deletes a lead in her chain', r.data === 1, r)
r = await tan.rpc('trash_delete', { p_kind: 'lead', p_ids: [un] }); check('…not one outside it', Boolean(r.error), r)
r = await tan.rpc('trash_purge', { p_ids: null, p_confirm: 'DELETE' }); check('Tanisha cannot delete for good', Boolean(r.error))
const main = (await admin.rpc('task_create', { p: { title: 'Main task', assignee_id: U.vandana } })).data.id; await admin.rpc('task_create', { p: { title: 'Child', assignee_id: U.vandana, parent_id: main } }); await admin.rpc('task_comment_add', { p_task: main, p_body: 'hello', p_mentions: [], p_link: null, p_file_path: null, p_file_name: null, p_file_type: null })
r = await tan.rpc('trash_delete', { p_kind: 'task', p_ids: [main] }); check('Tanisha deletes a task with its subtask', r.data === 1 && sql(`select count(*) from tasks where id='${main}' or parent_id='${main}'`) === '0', r)
check('Activity log entry stays', Number(sql(`select count(*) from activity_events where event_type='task_deleted' and entity_id='${main}'`)) === 1)
it = (await tan.rpc('trash_list')).data.find((i) => i.title === 'Main task'); r = await tan.rpc('trash_restore', { p_ids: [it.id] }); check('Restored with subtask and comment', !r.error && sql(`select (select count(*) from tasks where parent_id='${main}')||'/'||(select count(*) from task_comments where task_id='${main}')`) === '1/1', r)
r = await admin.rpc('brain_save', { p: { title: 'Fee objection script', body: 'Say: EMI is available.', section: 'company', page_type: 'script', tags: ['fee'], publish: true } }); const page = r.data.id
await admin.rpc('brain_save', { p: { id: page, title: 'Fee objection script', body: 'Listen first. Then say: EMI is available.', section: 'company', page_type: 'script', tags: ['fee'], publish: true } })
r = await tan.rpc('trash_delete', { p_kind: 'brain_page', p_ids: [page] }); check('Only Admin deletes Brain pages', Boolean(r.error))
await admin.rpc('trash_delete', { p_kind: 'brain_page', p_ids: [page] }); it = (await admin.rpc('trash_list')).data.find((i) => i.kind === 'brain_page'); check('Page in Trash keeps its versions', it.counts.versions === 2, it)
await admin.rpc('trash_restore', { p_ids: [it.id] }); r = await div.rpc('brain_search', { p_q: 'fee objection', p_section: null, p_limit: 5, p_published_only: true }); check('Restored page is searchable again', r.data?.some((x) => x.id === page), r)
await div.rpc('daily_update_submit', { p: { done: 'Reel posted', left: '', blocked: '', tomorrow: '' } }); let du = (await div.from('daily_updates').select('id').eq('user_id', U.divyanka).order('day', { ascending: false }).limit(1)).data?.[0]?.id
r = await aq.rpc('trash_delete', { p_kind: 'daily_update', p_ids: [du] }); check('Nobody deletes another person\'s update', Boolean(r.error))
r = await div.rpc('trash_delete', { p_kind: 'daily_update', p_ids: [du] }); check('Own update can be deleted on the same day', r.data === 1, r)
it = (await div.rpc('trash_list')).data.find((i) => i.kind === 'daily_update'); await div.rpc('trash_restore', { p_ids: [it.id] }); sql(`update daily_updates set day=day-1 where id='${du}'`)
r = await div.rpc('trash_delete', { p_kind: 'daily_update', p_ids: [du] }); check('…not the day after', /same day/.test(err(r)), r)
for (const t of ['One', 'Two', 'Three']) await admin.rpc('task_create', { p: { title: t + ' for AQ', assignee_id: U.aq } })
const mine = (await aq.from('notifications').select('id')).data, theirs = (await admin.from('notifications').select('id').limit(1)).data[0]
r = await aq.rpc('notifications_delete', { p_ids: [mine[0].id, theirs?.id ?? 0] }); check('Deletes own notification only', r.data === 1, r)
r = await aq.rpc('notifications_delete', { p_ids: null }); check('Clear all', (await count(aq, 'notifications')) === 0, r)
it = (await aq.rpc('trash_list')).data; await aq.rpc('trash_restore', { p_ids: it.filter((i) => i.kind === 'notification').map((i) => i.id) }); check('Notifications restored', (await count(aq, 'notifications')) === mine.length)
r = await admin.rpc('trash_purge', { p_ids: null, p_confirm: 'delete' }); check('Permanent delete needs the word DELETE', Boolean(r.error))
sql(`update trash_items set expires_at=now()-interval '1 minute' where title='Team lead'`); check('Auto-delete after 30 days', sql('select app.trash_sweep()') === '1' && Number(sql(`select count(*) from audit_log where action='auto_deleted_after_30_days'`)) === 1)
r = await admin.rpc('trash_purge', { p_ids: null, p_confirm: 'DELETE' }); check('Admin empties Trash, logged', r.data > 0 && sql('select count(*) from trash_items') === '0' && Number(sql(`select count(*) from audit_log where action='deleted_forever'`)) === r.data, r)

console.log('\nMember gets only own data from the API')
for (const [t, f] of [['user_departments', 'user_id'], ['reporting_lines', 'user_id']]) { r = await div.from(t).select('*'); check(`${t}: own rows only`, r.data?.length > 0 && r.data.every((x) => x[f] === U.divyanka), r.data) }
r = await div.from('departments').select('id'); check('departments: own only', r.data?.length === 1 && r.data[0].id === 'social', r.data)
r = await div.from('org_placeholders').select('*'); check('planned roles: none', !r.data?.length)
r = await div.from('activity_events').select('actor_id,person_id'); check('activity: own only', r.data?.every((x) => x.actor_id === U.divyanka || x.person_id === U.divyanka), r.data)
r = await div.rpc('department_kpis', { p_dept: 'calling' }); check('Other department numbers: none', !r.data?.length, r.data)
r = await div.rpc('update_calendar', { p_user: U.tanisha }); check('Other person\'s update calendar: none', !r.data?.length)
r = await div.rpc('team_board', {}); check('Board: own department only', r.data?.every((x) => x.department_id === 'social' || x.full_access), r.data)
r = await div.rpc('team_workflow', { p_from: '2026-01-01', p_to: '2027-12-31' }); check('Workflow report: own row only', (r.data ?? []).every((x) => x.id === U.divyanka), r.data)
r = await div.rpc('brain_section_names'); check('Brain section names still work for everyone', r.data?.length === 9)
await admin.rpc('task_create', { p: { title: 'Pay GST', assignee_id: U.abhigyan ?? U.founder, department_id: 'finance' } })
sql(`update tasks set is_private=false where title='Pay GST'`)
r = await tan.rpc('team_board', { p_department: 'finance' }); check('Finance detail hidden from Tanisha', !r.data?.length, r.data)
r = await tan.rpc('department_kpis', { p_dept: 'finance' }); check('Finance numbers hidden from Tanisha', !r.data?.length, r.data)
r = await tan.from('departments').select('id').eq('id', 'finance'); check('…but the Finance card is there', r.data?.length === 1)
for (const f of ['app.team_progress_all', 'app.admin_sample_leads']) check(`${f} is not callable by the team`, sql(`select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) from pg_proc p where p.oid::regproc::text='${f}'`) === 'f')
for (const [w, c] of [['Logged out', anon], ['Member', div]]) { r = await c.from('kpi_definitions').select('*'); check(`${w}: number definitions not readable directly`, Boolean(r.error)); r = await c.from('kpi_definitions').update({ name: 'x' }).neq('id', 0); check(`${w}: …or writable`, Boolean(r.error)) }
check('No public table is open without row security', sql(`select count(*) from pg_class c, unnest(array['anon','authenticated']) r where c.relnamespace='public'::regnamespace and c.relkind='r' and not c.relrowsecurity and has_table_privilege(r, c.oid, 'select,insert,update,delete')`) === '0')
r = await anon.rpc('trash_list'); check('Logged out: no Trash', Boolean(r.error)); r = await anon.rpc('ai_status'); check('Logged out: no AI', Boolean(r.error))

console.log('\nBrain AI: caps and privacy')
const secret = createHash('sha256').update('naukrisala-ai:unit-test').digest('hex')
const ask = (c, q = 'How to handle fee objection?', chat = null, reserve = 0.001) => c.rpc('ai_begin', { p_secret: secret, p_chat: chat, p_q: q, p_task: null, p_lead: null, p_reserve: reserve })
r = await ask(aq); check('Not connected yet → search only', r.data?.reason === 'not_connected', r)
r = await tan.rpc('ai_connect', { p_secret: secret }); check('Only Admin connects', Boolean(r.error))
r = await admin.rpc('ai_connect', { p_secret: secret }); check('Admin connects; only a hash is stored', !r.error && sql(`select hash from app.secrets where key='ai_server'`) !== secret, r)
r = await aq.rpc('ai_begin', { p_secret: 'guess', p_chat: null, p_q: 'hello there', p_task: null, p_lead: null, p_reserve: 0 }); check('Browser cannot call the AI functions directly', r.data?.ok === false, r)
r = await ask(aq); check('Question allowed and cost reserved', r.data?.ok && Number(sql(`select cost_usd from ai_usage_daily where user_id='${U.aq}'`)) === 0.001, r); const ch = r.data.chat
r = await aq.rpc('ai_finish', { p_secret: secret, p_chat: ch, p_day: r.data.day, p_reserve: 0.001, p: { content: 'Answer', tokens_in: 1000, tokens_out: 200, cost_usd: 0.0002, model: 'claude-haiku-5-5', proposals: [{ type: 'create_task', title: 'x' }] } }); const mid = r.data
check('Real cost replaces the reservation', Number(sql(`select cost_usd from ai_usage_daily where user_id='${U.aq}'`)) === 0.0002, r)
r = await tan.from('brain_messages').select('id'); check('Chats are private, even from Manager', r.data?.length === 0, r)
r = await admin.from('brain_chats').select('id'); check('Admin can audit', r.data?.length === 1)
r = await div.rpc('brain_message_mark', { p_id: mid, p_feedback: 1 }); check('Cannot rate another person\'s answer', Boolean(r.error))
r = await ask(div, 'peek in', ch); check('Cannot write into another person\'s chat', Boolean(r.error), r)
r = await aq.from('ai_usage_daily').update({ cost_usd: 0 }).eq('user_id', U.aq).select(); check('Usage cannot be edited', Boolean(r.error) || !r.data?.length)
r = await tan.rpc('ai_settings_save', { p: { enabled: true, model: 'claude-haiku-5-5', daily_cap: 500, monthly_cap_inr: 99999, usd_inr: 95 } }); check('Only Admin changes limits', Boolean(r.error))
r = await admin.from('app_settings').select('value').eq('key', 'brain_ai').single(); check('Default is the free model', r.data?.value.model === 'openai/gpt-oss-120b' && r.data.value.daily_cap === 15, r)
const set = (x) => admin.rpc('ai_settings_save', { p: { enabled: true, model: 'claude-haiku-5-5', daily_cap: 50, monthly_cap_inr: 1000, usd_inr: 95, ...x } })
await set({ daily_cap: 2 }); await ask(aq); r = await ask(aq); check('Daily cap stops the third message', r.data?.reason === 'daily_cap', r)
r = await aq.rpc('brain_chat_search', { p_chat: null, p_q: 'How to handle fee objection?', p_task: null, p_lead: null, p_reason: 'daily_cap' }); const sm = (await aq.from('brain_messages').select('*').eq('id', r.data.id).single()).data
check('…and Brain answers in search-only mode with the matching page', sm.mode === 'search' && /search results/.test(sm.notice) && sm.citations.some((c) => c.id === page), sm)
sql('delete from ai_usage_daily'); await set({ monthly_cap_inr: 10 })
const many = await Promise.all(Array.from({ length: 12 }, () => ask(div, 'parallel question', null, 0.02))); const passed = many.filter((x) => x.data?.ok).length
check('Twelve questions at once cannot overshoot the monthly cap', passed === 5 && Number(sql(`select sum(cost_usd)*95 from ai_usage_daily`)) <= 10, passed)
check('Admin is alerted once at the cap', Number(sql(`select count(*) from notifications where kind='ai_cap' and title like '%reached%'`)) === 1)
sql('delete from ai_usage_daily; delete from app.ai_state'); await set({ monthly_cap_inr: 10 }); r = await ask(div, 'eighty', null, 0.09); await div.rpc('ai_finish', { p_secret: secret, p_chat: r.data.chat, p_day: r.data.day, p_reserve: 0.09, p: { content: 'x', cost_usd: 0.09 } })
check('80% alert', Number(sql(`select count(*) from notifications where kind='ai_cap' and title like '%80\\%%'`)) === 1)
r = await admin.rpc('ai_usage_report'); check('Usage dashboard counts', r.data?.month_inr > 8 && r.data.people.length === 1 && r.data.departments[0].name, r)
r = await tan.rpc('ai_usage_report'); check('Dashboard is Admin only', Boolean(r.error))
r = await div.rpc('ai_context_match', { p_q: 'Kush lead status' }); check('AI context never includes leads the person cannot see', r.data?.leads.length === 0, r)
sql(`delete from ai_usage_daily; delete from app.ai_state; delete from app.secrets where key='ai_server'; delete from brain_chats`); sql(`update app_settings set value='{"enabled":true,"model":"openai/gpt-oss-120b","daily_cap":15,"monthly_cap_inr":1000,"usd_inr":95}' where key='brain_ai'`)
console.log(`\n${n - failed} of ${n} passed`); process.exit(failed ? 1 : 0)
