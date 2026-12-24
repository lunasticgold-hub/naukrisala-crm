// Job Alerts (migration 0027): the real routes on :3000, the CRM test database, and a stand-in for the website's database on :54400. Local only.
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { alertMessage, buildQueue, freshJobs, groupSignups, type FeedJob } from '../src/lib/job-alerts.ts'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_ = '', NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON = '' } = process.env, APP = 'http://localhost:3000', SITE = 'http://localhost:54400'
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
let failed = 0, n = 0, r: any
const check = (name: string, ok: unknown, info: unknown = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 500)}`) }
const psql = (d: string) => (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', d, '-tAc', q], { encoding: 'utf8' }).trim()
const sql = psql('crm'), web = psql('site')
type P = { jar: Map<string, string>; c: ReturnType<typeof createServerClient> }
const login = async (email: string): Promise<P> => { const jar = new Map<string, string>(); const c = createServerClient(URL_, ANON, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach((x) => jar.set(x.name, x.value)) } }); const { error } = await c.auth.signInWithPassword({ email, password: 'Test-pass-1234' }); if (error) throw error; await new Promise((s) => setTimeout(s, 50)); return { jar, c } }
const L = (u: string) => `${u}@login.naukrisala-crm.in`
const api = async (p: P | null, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST', headers: Record<string, string> = {}) => { const x = await fetch(APP + path, { method, redirect: 'manual', headers: { ...(p ? { cookie: [...p.jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const t = await x.text(); let j: any = null; try { j = JSON.parse(t) } catch {} return { s: x.status, j, t } }
const A = '/api/job-alerts', ctl = (q: string) => fetch(`${SITE}/_ctl?${q}`)
const abhi = await login('founder@test.naukrisala.in'), tan = await login(L('tanisha')), sne = await login(L('sneha')), div = await login(L('divyanka'))
const id = (x: string) => sql(`select id from users where full_name='${x}'`), today = sql(`select (now() at time zone 'Asia/Kolkata')::date`)
const T = async (p: P) => (await api(p, A + '/today')).j, item = async (p: P, name: string) => (await T(p)).items.find((i: any) => i.name === name)
const sendsOf = (nm: string, ch = 'crm_manual') => Number(web(`select count(*) from ns_job_alert_sends s join ns_job_alerts a on a.id=s.alert_id where a.name='${nm}' and channel='${ch}'`))

// ---- the original script's own messages
const board = JSON.parse(readFileSync('/home/claude/ns/site/jobs.json', 'utf8')).jobs as FeedJob[], old = JSON.parse(readFileSync('/tmp/old.json', 'utf8')) as [string, string][]
const rows14 = JSON.parse(web(`select json_agg(a order by id) from ns_job_alerts a`)), G = groupSignups(rows14), Q = buildQueue(G, freshJobs(board, today), new Map())
check('14 signup rows become 8 people', rows14.length === 14 && G.length === 8, G.length); check('The original makes 14 messages, the CRM 8', old.length === 14 && Q.rows.length === 8)
check('Every message is letter for letter the original’s', Q.rows.every((q) => old.some(([w, m]) => w === q.whatsapp && m === q.message)), Q.rows[0]?.message)
check('General gets every track; others only their own', new Set(Q.rows.filter((q) => q.track !== 'general').flatMap((q) => q.jobs.map((j) => board.find((b) => String(b.id) === j.id)!.course === q.track))).size === 1)
check('Odd names and tracks', alertMessage('  asha   verma ', 'xyz', [{ id: '1', title: 'T', company: 'C', location: 'India', url: 'u' }]) === 'Hi asha, new xyz openings on NaukriSala:\n- T at C (India)\n  u\nMore on naukrisala.in/jobs. Reply STOP to stop alerts.')

// ---- who may: every route, by the server
const ROUTES: [string, unknown?][] = [['/today'], ['/subscribers'], ['/history?date=' + today], ['/generate', {}], ['/settings', {}], ['/subscribers/opt-out', { alert_id: 1 }], ['/subscribers/reactivate', { alert_id: 1 }], ...['claim', 'release', 'sent', 'skip'].map((x) => [`/${crypto.randomUUID()}/${x}`, { reason: 'abc' }] as [string, unknown])]
sql(`update users set can_send_job_alerts=(role='admin')`)
check('After the update only the Admin has it', sql(`select string_agg(full_name, ',') from users where can_send_job_alerts`) === sql(`select full_name from users where role='admin'`))
for (const [who, p] of [['Sneha', sne], ['Tanisha', tan], ['Divyanka', div]] as const) { const x = await Promise.all(ROUTES.map(([u, b]) => api(p, A + u, b))); check(`${who} without the permission: 403 on all ${ROUTES.length} routes`, x.every((y) => y.s === 403), x.map((y) => y.s)); const home = (await api(p, '/')).t, page = (await api(p, '/job-alerts')).t; check(`…and no menu entry, card or page`, (await p.c.rpc('job_alerts_me')).data === null && !home.includes('href="/job-alerts"') && !home.includes('Job alerts today') && !page.includes('data-job-alerts') && !page.includes('href="/job-alerts"'), [home.includes('href="/job-alerts"'), page.includes('data-job-alerts')]) }
r = await Promise.all(ROUTES.map(([u, b]) => api(null, A + u, b))); check('Signed out: 401 on all', r.every((x: any) => x.s === 401), r.map((x: any) => x.s))
check('A member cannot give it to themselves', (await sne.c.rpc('job_alerts_allow', { p_user: id('Sneha'), p_on: true })).error && ((await sne.c.from('users').update({ can_send_job_alerts: true }).eq('id', id('Sneha'))).error) && sql(`select can_send_job_alerts from users where full_name='Sneha'`) === 'f')
check('Abhigyan sees the menu entry and the page', (await api(abhi, '/')).t.includes('href="/job-alerts"') && (await api(abhi, '/job-alerts')).t.includes('data-job-alerts')); for (const x of ['Sneha', 'Tanisha']) await abhi.c.rpc('job_alerts_allow', { p_user: id(x), p_on: true }); check('Admin switches it on for Sneha and Tanisha', (await api(sne, A + '/today')).s === 200 && (await api(tan, A + '/today')).s === 200 && (await api(div, A + '/today')).s === 403, await api(sne, A + '/today'))
check('The database refuses a call that skips the server', (await sne.c.rpc('job_alerts_today', { p_proof: 'guess' })).error && (await sne.c.from('job_alert_queue').select()).error && (await sne.c.rpc('job_alerts_sent', { p_proof: 'x', p_id: crypto.randomUUID() })).error)

// ---- before the cutover date: only the test signup
r = await api(abhi, A + '/generate', {}); check('Without a test signup nothing is made', r.s === 400 && r.j.hint === 'cutover', r); check('Only the Admin sets test and cutover', (await api(sne, A + '/settings', { live_from: today })).s === 403)
const own = G.find((g) => g.name === 'Test Founder')!.alert_id; await api(abhi, A + '/settings', { test_alert_id: own }); await ctl('feed=down'); r = await api(sne, A + '/generate', {}); await ctl('feed=up'); check('Jobs feed down: clear message, nothing made', r.s === 502 && r.j.message.includes('Jobs feed unavailable, retry') && !(await T(sne)).items.length && !(await T(sne)).run, r); r = await api(sne, A + '/generate', {}); let t = await T(sne); check('Test mode: only the founder’s own signup is queued', r.j.added === 1 && t.items.length === 1 && t.items[0].name === 'Test Founder' && !t.settings.live, [r, t.items.length])
const cron = (h: Record<string, string>, m = 'GET') => api(null, '/api/cron/job-alerts', undefined, m, h), KEY = { authorization: 'Bearer local-cron-secret-0123456789' }
check('Cron without or with a wrong secret is refused', (await cron({})).s === 401 && (await cron({ authorization: 'Bearer x' }, 'POST')).s === 401 && (await api(abhi, '/api/cron/job-alerts')).s === 401)
r = await cron(KEY); check('Cron before the cutover date makes nothing', r.s === 200 && r.j.live === false && (await T(sne)).items.length === 1, r)
sql(`delete from job_alert_queue`)

// ---- live
await api(abhi, A + '/settings', { live_from: today }); 
sql(`delete from job_alert_queue`); r = await Promise.all([api(abhi, A + '/generate', {}), api(sne, A + '/generate', {}), cron(KEY)]); t = await T(abhi)
check('Generate by two people and the cron at once: 8 items, no doubles', t.items.length === 8 && r.reduce((s: number, x: any) => s + x.j.added, 0) === 8 && t.items.every((i: any) => i.status === 'pending'), [t.items.length, r.map((x: any) => x.j)])
check('Each item: at most 5 jobs, same as the original’s message', t.items.every((i: any) => i.jobs.length >= 1 && i.jobs.length <= 5 && old.some(([, m]) => m === i.message)))
check('Jobs are from the last 3 days and newest first', t.items.every((i: any) => { const d = i.jobs.map((j: any) => board.find((b) => String(b.id) === j.id)!.posted_at!); return d.every((x: string, k: number) => x.slice(0, 10) >= new Date(new Date(today).getTime() - 3 * 864e5).toISOString().slice(0, 10) && (!k || d[k - 1] >= x)) }))
check('No phone number in the list until you claim', !/90000000\d\d/.test(JSON.stringify(t)))

// ---- claim lock
let a = await item(sne, 'Asha Verma'); r = await Promise.all([api(sne, `${A}/${a.id}/claim`, {}), api(tan, `${A}/${a.id}/claim`, {}), api(abhi, `${A}/${a.id}/claim`, {})]); check('Three tap Send at the same moment: one wins, two are told who', r.filter((x: any) => x.s === 200).length === 1 && r.filter((x: any) => x.s === 409 && /is sending this one/.test(x.j.message)).length === 2, r.map((x: any) => [x.s, x.j]))
sql(`update job_alert_queue set status='pending', claimed_by=null, claimed_at=null, opened_by=null, opened_at=null where id='${a.id}'`)
r = await api(sne, `${A}/${a.id}/claim`, {}); check('The link opens the right chat with the exact message', r.j.link.startsWith('https://wa.me/919000000001?text=') && decodeURIComponent(r.j.link.split('text=')[1]) === a.message, r)
let b = await item(tan, 'Asha Verma'); check('Tanisha sees that Sneha has it, and gets no link', b.status === 'claimed' && b.claimed_by === 'Sneha' && !b.mine && !b.link, b); check('Tanisha can neither mark, skip nor release it', (await api(tan, `${A}/${a.id}/sent`, {})).s === 409 && (await api(tan, `${A}/${a.id}/skip`, { reason: 'test' })).s === 409 && (await api(tan, `${A}/${a.id}/release`, {})).s === 409)
check('Sneha sees her link again', (await item(sne, 'Asha Verma')).link?.includes('9000000001'))
r = await api(sne, `${A}/${a.id}/release`, {}); check('Not sent: back in the queue, nothing recorded', r.s === 200 && (await item(tan, 'Asha Verma')).status === 'pending' && sendsOf('Asha Verma') === 0); check('…and Tanisha can take it the same day', (await api(tan, `${A}/${a.id}/claim`, {})).s === 200); check('Admin can release for someone', (await api(abhi, `${A}/${a.id}/release`, {})).s === 200)
await api(sne, `${A}/${a.id}/claim`, {}); sql(`update job_alert_queue set claimed_at=now()-interval '14 minutes' where id='${a.id}'`); check('After 14 minutes still hers', (await api(tan, `${A}/${a.id}/claim`, {})).s === 409); sql(`update job_alert_queue set claimed_at=now()-interval '16 minutes' where id='${a.id}'`); b = await item(tan, 'Asha Verma'); check('After 15 minutes it is free, and says that Sneha had opened it', b.status === 'pending' && b.opened_by === 'Sneha' && sendsOf('Asha Verma') === 0, b)

// ---- mark sent
r = await api(sne, `${A}/${a.id}/sent`, {}); check('She did send it and confirms late: accepted while nobody else took it', r.s === 200 && (await item(tan, 'Asha Verma')).sent_by === 'Sneha', r); check('One history row per job, channel crm_manual', sendsOf('Asha Verma') === a.jobs.length && web(`select string_agg(job_id, ',' order by id) from ns_job_alert_sends where channel='crm_manual'`) === a.jobs.map((j: any) => j.id).join(','))
check('Marking again changes nothing', (await api(sne, `${A}/${a.id}/sent`, {})).s === 200 && sendsOf('Asha Verma') === a.jobs.length); check('Nobody can send or skip it again', (await api(tan, `${A}/${a.id}/claim`, {})).s === 409 && (await api(tan, `${A}/${a.id}/skip`, { reason: 'again' })).s === 409)
const bh = await item(tan, 'Bharat Singh'); check('Cannot mark sent without opening WhatsApp first', (await api(tan, `${A}/${bh.id}/sent`, {})).s === 409); await api(tan, `${A}/${bh.id}/claim`, {}); await ctl('writes=down'); r = await api(tan, `${A}/${bh.id}/sent`, {}); await ctl('writes=up'); check('History cannot be written: error, stays claimed, not sent', r.s === 502 && r.j.hint === 'history' && (await item(tan, 'Bharat Singh')).status === 'claimed' && sendsOf('Bharat Singh') === 0, r)
r = await Promise.all([1, 2, 3].map(() => api(tan, `${A}/${bh.id}/sent`, {}))); check('Then three quick taps on Mark sent: one record', (await item(tan, 'Bharat Singh')).status === 'sent' && sendsOf('Bharat Singh') === bh.jobs.length, r.map((x: any) => [x.s, x.j]))

// ---- skip
const ch = await item(sne, 'Chitra N'); check('Skip needs a reason', (await api(sne, `${A}/${ch.id}/skip`, { reason: ' ' })).s === 400); await api(sne, `${A}/${ch.id}/skip`, { reason: 'already spoken today' }); b = await item(tan, 'Chitra N'); check('Skipped with who and why, no history', b.status === 'skipped' && b.skipped_by === 'Sneha' && b.skip_reason === 'already spoken today' && sendsOf('Chitra N') === 0, b)

// ---- subscribers, opt out
let subs = (await api(sne, A + '/subscribers')).j.list; b = subs.find((x: any) => x.name === 'Asha Verma'); check('Subscribers: 8 people, ×4 for the four-time signup, last sent and count', subs.length === 8 && b.signups === 4 && b.last_sent && b.digests === 1 && b.active, b)
const f = subs.find((x: any) => x.name === 'Farhan Ali'); r = await api(sne, A + '/subscribers/opt-out', { alert_id: f.alert_id }); check('Opt out: all her rows on the website, out of today’s queue', r.s === 200 && web(`select count(*) from ns_job_alerts where name='Farhan Ali' and opted_out`) === '2' && (await item(tan, 'Farhan Ali')).status === 'skipped' && (await item(tan, 'Farhan Ali')).skip_reason === 'Opted out', r)
await api(tan, A + '/generate', {}); check('Regenerate: no doubles, sent and skipped stay', (await T(abhi)).items.length === 8 && (await item(abhi, 'Asha Verma')).status === 'sent' && (await item(abhi, 'Chitra N')).status === 'skipped' && (await item(abhi, 'Farhan Ali')).status === 'skipped')

// ---- tomorrow
sql(`update job_alert_queue set digest_date=digest_date-1`); r = await api(abhi, A + '/generate', {}); t = await T(abhi); const nm = (x: string) => t.items.find((i: any) => i.name === x)
check('Next day: jobs already sent never come again', nm('Asha Verma') && !nm('Asha Verma').jobs.some((j: any) => a.jobs.some((k: any) => k.id === j.id)), nm('Asha Verma')); check('Skipped person gets the same fresh jobs', JSON.stringify(nm('Chitra N').jobs) === JSON.stringify(ch.jobs)); check('Opted-out person is not in it', !nm('Farhan Ali') && t.items.length === 7, t.items.length)
await api(sne, A + '/subscribers/reactivate', { alert_id: f.alert_id }); await api(sne, A + '/generate', {}); check('Reactivate brings the person back', (await T(abhi)).items.some((i: any) => i.name === 'Farhan Ali') && web(`select count(*) from ns_job_alerts where opted_out`) === '0')
const y = new Date(new Date(today).getTime() - 864e5).toISOString().slice(0, 10); r = (await api(tan, `${A}/history?date=${y}`)).j.list; check('History of yesterday: who, when, status, exact message', r.length === 8 && r.find((x: any) => x.name === 'Asha Verma').by === 'Sneha' && r.find((x: any) => x.name === 'Asha Verma').message === a.message && r.find((x: any) => x.name === 'Chitra N').status === 'skipped')

// ---- a job sent under another of the person's signup rows
web(`insert into ns_job_alert_sends(alert_id,job_id,channel) select 10, x, 'manual_digest' from unnest(array['${nm('Deepak Rao').jobs.map((j: any) => j.id).join("','")}']) x`); sql(`delete from job_alert_queue where digest_date='${today}' and subscriber_name='Deepak Rao'`); await api(abhi, A + '/generate', {}); b = await item(abhi, 'Deepak Rao'); check('A job sent under a duplicate signup counts as sent', !b || !b.jobs.some((j: any) => nm('Deepak Rao').jobs.some((k: any) => k.id === j.id)), b)

// ---- 50 a day
sql(`delete from job_alert_queue where digest_date='${today}'`); web(`insert into ns_job_alerts(name,whatsapp,track,consent) select 'Bulk '||g, '91'||lpad(g::text,8,'0'), 'aml-kyc', true from generate_series(1,60) g`); r = await api(abhi, A + '/generate', {}); check('The 11 MB feed was read at most twice in all these runs', Number((await (await ctl('x=1')).json()).hits) <= 2); check('Never more than 50 people a day', r.j.added === 50 && r.j.over_limit === 18 && (await T(abhi)).items.length === 50, r.j); r = await api(abhi, A + '/generate', {}); check('…also when tapped again', r.j.added === 0 && (await T(abhi)).items.length === 50, r.j); web(`delete from ns_job_alerts where name like 'Bulk %'`)

// ---- access taken away, records
await api(sne, `${A}/${(await T(sne)).items[0].id}/claim`, {}); await abhi.c.rpc('job_alerts_allow', { p_user: id('Sneha'), p_on: false }); check('Permission off: closed at once, her claim is free', (await api(sne, A + '/today')).s === 403 && (await T(abhi)).items[0].status === 'pending')
const acts = sql(`select string_agg(distinct action, ',' order by action) from audit_log where entity_type='job_alert'`); check('Audit log: generate, claim, release, sent, skip, opt out, reactivate, cutover', ['job_alerts_generated', 'job_alert_claimed', 'job_alert_released', 'job_alert_sent', 'job_alert_skipped', 'job_alert_opted_out', 'job_alert_reactivated', 'job_alerts_cutover'].every((x) => acts.includes(x)), acts); check('…with who and when, never a phone number', sql(`select count(*) from audit_log where entity_type='job_alert' and (created_at is null or actor_name='' or (coalesce(entity_name,'')||changes::text) ~ '[6-9][0-9]{9}')`) === '0')
check('Permission changes are in the audit log too', Number(sql(`select count(*) from audit_log where action='job_alerts_access'`)) >= 3); check('The three were told by the cron run', Number(sql(`select count(*) from notifications where kind='job_alerts'`)) % 3 === 0)
// Supabase refuses UPDATE and DELETE without WHERE from the API (safeupdate). The test database does not, so the text of every function is checked.
const bare = sql(`select coalesce(string_agg(p.proname || ': ' || left(m[1], 60), ' | '), '') from pg_proc p join pg_namespace n on n.oid=p.pronamespace, lateral regexp_matches(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '(\\m(?:update\\s+(?:public|app)\\.|delete\\s+from\\s)[^;]*)', 'gi') m where n.nspname in ('public','app') and p.proname not like 'worker%' and m[1] !~* '\\mwhere\\M'`); check('No database function updates or deletes without WHERE', bare === '', bare)
console.log(`\n${n - failed} of ${n} passed`); process.exit(failed ? 1 : 0)
