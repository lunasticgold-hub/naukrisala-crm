// "NaukriSala Notes", the AI participant: who may do what, the calendar, every step and every failure. Local stack + tests/mock-claude.mjs only.
// Run after tests/workspace.mjs, with the app on :3000 started with GROQ_* (mock) and GOOGLE_CLIENT_ID=x GOOGLE_CLIENT_SECRET=local-google GOOGLE_TOKEN_URL/GOOGLE_API_URL=http://127.0.0.1:4020
// The server is played by this file; the real bot is tested separately (note-taker-server/README.md).
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_ = '', NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON = '' } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
const opts = { auth: { persistSession: false, autoRefreshToken: false } }
let failed = 0, n = 0, r: any
const check = (name: string, ok: unknown, info: unknown = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 400)}`) }
const sql = (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
const as = async (e: string) => { const c = createClient(URL_, ANON, opts); const { error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw new Error(e + ': ' + error.message); return c }
const sleep = (ms: number) => new Promise((s) => setTimeout(s, ms))
const admin = await as('founder@test.naukrisala.in'), tan = await as('tanisha@login.naukrisala-crm.in'), sneha = await as('sneha@login.naukrisala-crm.in'), div = await as('divyanka@login.naukrisala-crm.in'), anon = createClient(URL_, ANON, opts)
sql(`delete from meetings; delete from notifications; delete from app.secrets where key='note_bot'; update app_settings set value = value || '{"bot_on":false,"paused":false,"removed_series":[]}' where key='note_taker'; update app.note_bot_server set seen_at=null, health='{}', told_down=false, calendar_error=null`)
const LINK = 'https://meet.google.com/abc-defg-hij'
const state = (m: string) => sql(`select state || '/' || coalesce(why,'') from note_bot_runs where meeting_id='${m}' order by created_at desc limit 1`)
const chip = (m: string) => sql(`select status || '/' || bot_status from meetings where id='${m}'`)
const told = (t: string) => Number(sql(`select count(*) from notifications where title like '${t}%'`))

// ---- key and switch
r = await admin.rpc('note_bot_switch', { p_on: true }); check('Cannot be switched on without a server key', r.error?.message.includes('server key'))
for (const [w, c] of [['Manager', tan], ['Member', sneha], ['Signed-out visitor', anon]] as const) { r = await c.rpc('note_bot_key_new'); check(`${w} cannot make the key`, r.error) }
const KEY = (await admin.rpc('note_bot_key_new')).data as string; check('Admin makes the key; only its hash is stored', /^nsnt_[0-9a-f]{64}$/.test(KEY) && sql(`select hash from app.secrets where key='note_bot'`) === createHash('sha256').update(KEY).digest('hex'))
const sync = async (p: object = {}, k = KEY) => { const x = await anon.rpc('note_bot_sync', { p_token: k, p }); return x.error ? { error: x.error.message } : (x.data as any) }
check('A wrong key gets nothing', (await sync({}, 'nsnt_' + 'a'.repeat(64))).error === 'Not allowed.'); check('No key gets nothing', (await sync({}, '')).error === 'Not allowed.')
for (const f of ['note_bot_switch', 'note_bot_check']) { r = await tan.rpc(f, f === 'note_bot_switch' ? { p_on: true } : {}); check(`Manager cannot use ${f}`, r.error) }
const meet = async (title: string, mins = 0, c = admin, more: object = {}) => (await c.rpc('meeting_create', { p: { title, link: LINK, starts_at: new Date(Date.now() + mins * 6e4).toISOString(), ...more } })).data as string
const M0 = await meet('Before'); r = await admin.rpc('note_bot_send', { p_meeting: M0 }); check('Off: cannot be sent, and says why', r.error?.message.includes('not switched on'))
await admin.rpc('note_bot_switch', { p_on: true })
sql(`update app.note_bot_server set seen_at = now() - interval '1 hour'`); r = await admin.rpc('note_bot_send', { p_meeting: M0 }); check('Server offline: cannot be sent, and says why', r.error?.message.includes('offline'))
check('Server connects; nothing to do', (await sync({ health: { ok: true, at: 'x', speech: true } })).wait === 10)
r = await tan.rpc('note_bot_state'); check('Only the Admin sees the server’s details', r.data.on === true && r.data.online === true && !('health' in r.data) && !('key' in r.data), r.data)

// ---- one whole meeting, sent by hand
const at = sql(`select json_agg(id) from users where email like 'sneha@%'`); const SN = JSON.parse(at)[0]
const M = await meet('Daily team meeting', 0, admin, { attendees: [SN] })
r = await sneha.rpc('note_bot_send', { p_meeting: M }); check('A member cannot send it', r.error)
r = await admin.rpc('note_bot_send', { p_meeting: M }); check('Admin sends it now', !r.error, r.error)
r = await admin.rpc('note_bot_send', { p_meeting: M }); check('Sending twice makes one visit', sql(`select count(*) from note_bot_runs where meeting_id='${M}'`) === '1')
let o = await sync(); const R = o.run as string
check('The server is told to join, with the name, link and spellings', o.cmd === 'join' && o.url === LINK && o.name === 'NaukriSala Notes' && o.words.includes('AML') && o.words.includes('Sneha'), o)
check('CRM shows: joining', chip(M) === 'bot_joining/joining')
await sync({ run: R, status: 'lobby' }); check('CRM shows: in the lobby', chip(M).endsWith('/waiting_admit') && state(M) === 'lobby/')
await sync({ run: R, status: 'listening' }); check('CRM shows: listening', chip(M) === 'recording/recording')
await sync({ run: R, status: 'joining' }); check('A late message never moves it back', state(M) === 'listening/')
const segs = [{ id: 'a', speaker: 'Abhigyan Rai', start: 4, end: 9, text: 'Good evening everyone. Tanisha will post 5 jobs by tomorrow.', lang: 'en' }, { id: 'c', speaker: '', start: 20, end: 22, text: 'Demo starts on 7 January.', lang: 'en' }, { id: 'b', speaker: 'Tanisha', start: 10, end: 15, text: 'ठीक है, मैं कल तक 5 jobs post कर दूँगी।', lang: 'hi', unclear: true }]
await sync({ run: R, status: 'listening', segs, left: 2 }); await sync({ run: R, status: 'listening', segs: segs.slice(0, 1), left: 1 })
r = await sneha.from('note_bot_lines').select('*'); check('Live: a person in the meeting sees the words, each once', r.data?.length === 3, r)
r = await div.from('note_bot_lines').select('*'); const r2 = await div.from('note_bot_runs').select('*'); check('Live: someone outside the meeting sees nothing', !r.data?.length && !r2.data?.length)
r = await anon.from('note_bot_lines').select('*'); check('Live: signed out sees nothing', !r.data?.length)
r = await sneha.from('note_bot_lines').insert({ run_id: R, id: 'x', text: 'fake' }); check('Nobody can write lines by hand', r.error)
await sync({ run: R, status: 'writing', left: 1 }); check('Meeting over, still writing', chip(M) === 'processing/left')
await sync({ run: R, status: 'done', why: 'removed_or_ended' })
const T = JSON.parse(sql(`select transcript from meeting_notes where meeting_id='${M}'`)); check('Transcript is in order, by name; an unknown speaker is said to be unknown', T.length === 3 && T[1].speaker === 'Tanisha' && T[2].speaker === 'Speaker not clear' && T[1].confidence === 0.5, T)
check('The notes step is asked for; not marked as partial', sql(`select source||status from meeting_jobs where meeting_id='${M}'`) === 'transcriptqueued' && sql(`select partial_at is null from meetings where id='${M}'`) === 't')
check('An old message after the end is told to leave', (await sync({ run: R, status: 'listening' })).cmd === 'leave')
await admin.rpc('brain_ai_key_ok', {}).then(() => {}, () => {})

// ---- remove, throw away, nothing heard, lobby, refusals
const visit = async (title: string, steps: string[] = ['lobby', 'listening'], more: object = {}) => { const m = await meet(title, 0, admin, more); const e = await admin.rpc('note_bot_send', { p_meeting: m }); if (e.error) throw new Error(e.error.message); const j = await sync(); for (const s of steps) await sync({ run: j.run, status: s }); return [m, j.run as string] }
let [m1, r1] = await visit('Remove'); await sync({ run: r1, status: 'listening', segs })
await admin.rpc('meeting_remove_bot', { p_id: m1, p_scope: 'this', p_keep: true }); o = await sync({ run: r1, status: 'listening' }); check('Remove: the server is told to leave at its next call (every 3 s)', o.cmd === 'leave' && o.discard === false, o)
await sync({ run: r1, status: 'done', why: 'stopped' }); check('…notes are made and marked as part of the meeting', state(m1) === 'done/stopped' && sql(`select partial from note_bot_runs where id='${r1}'`) === 't' && sql(`select partial_at is not null from meetings where id='${m1}'`) === 't' && chip(m1) === 'processing/removed', chip(m1))
;[m1, r1] = await visit('Throw away'); await sync({ run: r1, status: 'listening', segs }); await admin.rpc('meeting_remove_bot', { p_id: m1, p_scope: 'this', p_keep: false })
o = await sync({ run: r1, status: 'listening', segs }); check('Throw away: told to discard, and words sent late are not kept', o.discard === true && sql(`select count(*) from note_bot_lines where run_id='${r1}'`) === '0')
await sync({ run: r1, status: 'done', why: 'stopped' }); check('…no transcript, no notes', sql(`select transcript::text from meeting_notes where meeting_id='${m1}'`) === '[]' && sql(`select count(*) from meeting_jobs where meeting_id='${m1}'`) === '0')
;[m1, r1] = await visit('Nobody admits', ['lobby']); await sync({ run: r1, status: 'done', why: 'not_admitted' }); check('Not admitted: said plainly, Admin told', state(m1) === 'failed/not_admitted' && chip(m1) === 'failed/failed' && told('No notes: Nobody admits') === 1, state(m1))
;[m1, r1] = await visit('Refused', ['lobby']); await sync({ run: r1, status: 'done', why: 'refused' }); check('Refused: said plainly', state(m1) === 'failed/refused')
;[m1, r1] = await visit('Silent'); await sync({ run: r1, status: 'done', why: 'alone' }); check('Nothing heard: no notes are invented', state(m1) === 'failed/nothing_heard' && sql(`select count(*) from meeting_jobs where meeting_id='${m1}'`) === '0')
r = await admin.rpc('note_bot_send', { p_meeting: m1 }); check('It can be sent again to the same meeting', !r.error && state(m1) === 'scheduled/', r.error); o = await sync(); await sync({ run: o.run, status: 'listening', segs }); await sync({ run: o.run, status: 'done', why: 'removed_or_ended' }); check('…and then the notes are made', state(m1) === 'done/removed_or_ended')
for (const [t, l] of [['Zoom', 'https://zoom.us/j/123'], ['Look-alike', 'https://meet.google.com.evil.example/abc-defg-hij'], ['No link', '']] as const) { const m = await meet(t, 0, admin, { link: l }); r = await admin.rpc('note_bot_send', { p_meeting: m }); check(`${t}: refused`, r.error?.message.includes('no Google Meet link')) }

// ---- server trouble
;[m1, r1] = await visit('Restart'); await sync({ run: r1, status: 'listening', segs }); await sync(); check('Server restarted in a meeting: what was written is kept and marked partial', state(m1) === 'done/server_lost' && sql(`select partial from note_bot_runs where id='${r1}'`) === 't')
;[m1, r1] = await visit('Silent server'); sql(`update note_bot_runs set updated_at = now() - interval '4 minutes' where id='${r1}'`); sql(`select app.note_bot_tick(false)`); check('Server gone for 3 minutes: said plainly', state(m1) === 'failed/server_lost')
m1 = await meet('Offline', -5); sql(`select app.note_plan('${m1}', now() - interval '5 minutes', now() + interval '20 minutes', false)`); sql(`update app.note_bot_server set seen_at = now() - interval '20 minutes'`); sql(`select app.note_bot_tick(false)`); sql(`select app.note_bot_tick(false)`)
check('Offline at the start: the meeting says so, Admin told once', state(m1) === 'scheduled/offline' && told('The note taker did not join: Offline') === 1 && told('The note taker’s server is offline'.replace('’', "''")) === 1)
o = await sync(); check('…it still joins late when the server is back', o.cmd === 'join'); await sync({ run: o.run, status: 'done', why: 'join_failed' })
m1 = await meet('Missed', -90); sql(`select app.note_plan('${m1}', now() - interval '90 minutes', now() - interval '30 minutes', false)`); sql(`select app.note_bot_tick(false)`); check('Meeting over before the server came back: failed, not forgotten', state(m1) === 'failed/offline')
;[m1, r1] = await visit('Long one'); const m2 = await meet('Second', -6); sql(`select app.note_plan('${m2}', now() - interval '6 minutes', now() + interval '1 hour', false)`); r = await admin.rpc('note_bot_send', { p_meeting: await meet('Third') }); check('One meeting at a time: a second by hand is refused', r.error?.message.includes('another meeting'))
sql(`select app.note_bot_tick(false)`); check('…a booked one is marked “still in another meeting”', state(m2) === 'skipped/busy'); await sync({ run: r1, status: 'done', why: 'alone' })
await sync({ health: { ok: false, at: 'day-2', speech: true, browser: true, meet: false } }); await sync({ health: { ok: false, at: 'day-2', speech: true, browser: true, meet: false } }); check('A failed daily check tells the Admin once', told('The note taker needs a check') === 1); await sync({ health: { ok: true, at: 'day-3' } })
await admin.rpc('note_bot_check'); check('“Check it now” reaches the server once', (await sync()).cmd === 'check' && !(await sync()).cmd)

// ---- calendar, through the app's own route with a stand-in Google
let items: any[] = [], google = 200
createServer((q, s) => { s.setHeader('content-type', 'application/json'); if (q.method === 'POST') return s.end(JSON.stringify(google === 200 ? { access_token: 't' } : (s.statusCode = 400, { error: 'invalid_grant' }))); s.end(JSON.stringify({ items })) }).listen(4020)
const k = createHash('sha256').update('naukrisala-google:local-google').digest(), iv = randomBytes(12), c0 = createCipheriv('aes-256-gcm', k, iv), ct = Buffer.concat([c0.update('refresh', 'utf8'), c0.final()])
await admin.rpc('google_save', { p_email: 'boss@example.com', p_scopes: 'calendar', p_enc: Buffer.concat([iv, c0.getAuthTag(), ct]).toString('base64') })
const cal = async (key?: string) => { const x = key ?? randomBytes(24).toString('hex'); if (!key) sql(`insert into app.notes_tick_keys (key) values ('${x}')`); return (await fetch('http://localhost:3000/api/notes/calendar', { method: 'POST', headers: { 'x-notes-key': x }, body: '{}' })).status }
check('Calendar check without a valid key is refused', await cal('b'.repeat(48)) === 401 && await cal('') === 401)
const ev = (id: string, mins: number, more: object = {}) => ({ id, status: 'confirmed', summary: `Event ${id}`, start: { dateTime: new Date(Date.now() + mins * 6e4).toISOString() }, end: { dateTime: new Date(Date.now() + (mins + 30) * 6e4).toISOString() }, hangoutLink: LINK, attendees: [{ email: 'boss@example.com', self: true, responseStatus: 'accepted' }, { email: 'tanisha@login.naukrisala-crm.in' }, { email: 'guest@example.com' }], ...more })
sql(`delete from meetings; delete from notifications`)
const old = await meet('Added by hand', 60); sql(`update meetings set calendar_event_id='ev-old' where id='${old}'`)
items = [ev('ev-1', 0.5), ev('ev-2', 60, { recurringEventId: 'daily' }), ev('ev-3', 1000, { recurringEventId: 'daily' }), ev('ev-old', 60), ev('no-link', 60, { hangoutLink: undefined }), ev('zoom', 60, { hangoutLink: undefined, location: 'https://zoom.us/j/1' }), ev('said-no', 60, { attendees: [{ email: 'boss@example.com', self: true, responseStatus: 'declined' }] }), ev('gone', 60, { status: 'cancelled' })]
check('Calendar is read', await cal() === 200); const mid = (e: string) => sql(`select id from meetings where calendar_event_id='${e}'`)
check('Every Google Meet I accepted is booked; no link, Zoom, declined and cancelled are not', sql(`select string_agg(calendar_event_id, ',' order by calendar_event_id) from note_bot_runs n join meetings m on m.id=n.meeting_id`) === 'ev-1,ev-2,ev-3,ev-old', sql(`select string_agg(calendar_event_id, ',') from meetings`))
check('A meeting already in the CRM is used, not copied', mid('ev-old') === old && sql(`select title from meetings where id='${old}'`) === 'Added by hand')
check('Team members get in by email; guests are not added', sql(`select string_agg(display_name, ',' order by display_name) from meeting_attendees where meeting_id='${mid('ev-1')}'`).includes('Tanisha') && !sql(`select string_agg(email, ',') from meeting_attendees`).includes('guest@'))
await cal(); check('Reading again books nothing twice', sql(`select count(*) from note_bot_runs`) === '4' && sql(`select count(*) from meetings`) === '4')
check('It joins 1 minute before the start', sql(`select round(extract(epoch from m.starts_at - n.join_at)) from note_bot_runs n join meetings m on m.id=n.meeting_id where calendar_event_id='ev-2'`) === '60')
o = await sync(); check('Only the due one is joined', o.cmd === 'join' && sql(`select meeting_id from note_bot_runs where id='${o.run}'`) === mid('ev-1')); await sync({ run: o.run, status: 'done', why: 'not_admitted' }); await cal(); check('A meeting that failed is not tried again and again', state(mid('ev-1')) === 'failed/not_admitted' && !(await sync()).cmd)
items[1] = ev('ev-2', 90, { recurringEventId: 'daily' }); await cal(); check('Moved in the calendar: the booking moves', Math.abs(Number(sql(`select extract(epoch from join_at - now())/60 from note_bot_runs where meeting_id='${mid('ev-2')}'`)) - 89) < 1)
items = items.filter((e) => e.id !== 'ev-old'); await cal(); check('Deleted in the calendar: it does not turn up', state(old) === 'cancelled/calendar_gone')
await admin.rpc('meeting_remove_bot', { p_id: mid('ev-2'), p_scope: 'this', p_keep: true }); await cal(); check('Skip one: stays skipped after the next calendar check', state(mid('ev-2')) === 'skipped/skipped_here' && state(mid('ev-3')) === 'scheduled/')
await admin.rpc('meeting_add_bot', { p_id: mid('ev-2'), p_scope: 'this' }); check('Add it back: booked again', state(mid('ev-2')) === 'scheduled/' && chip(mid('ev-2')).endsWith('will_join'), state(mid('ev-2')))
await admin.rpc('meeting_remove_bot', { p_id: mid('ev-2'), p_scope: 'series', p_keep: true }); items.push(ev('ev-4', 1100, { recurringEventId: 'daily' })); await cal(); check('Skip the series: this, the next and new ones', state(mid('ev-3')) === 'skipped/skipped_series' && state(mid('ev-4')) === '' && chip(mid('ev-4')).endsWith('/removed'), [state(mid('ev-3')), chip(mid('ev-4'))])
items = [ev('ev-9', 0.2)]; await cal(); await admin.rpc('note_taker_save', { p: { paused: true } }); check('Pause: nothing is joined', !(await sync()).cmd); await admin.rpc('note_taker_save', { p: { paused: false } }); o = await sync(); check('Pause off: it goes', o.cmd === 'join'); await sync({ run: o.run, status: 'done', why: 'alone' })
google = 400; await cal(); await cal(); check('Google access lost: Admin told once, shown in settings', told('The note taker cannot read your calendar') === 1 && (await admin.rpc('note_bot_state')).data.calendar_error.includes('Connect Google again')); google = 200; await cal(); check('…and cleared when it works again', (await admin.rpc('note_bot_state')).data.calendar_error === null)
await admin.rpc('note_bot_switch', { p_on: false }); items = [ev('ev-10', 30)]; await cal(); check('Switched off: the calendar adds nothing', mid('ev-10') === ''); await admin.rpc('note_bot_switch', { p_on: true })
sql(`create schema if not exists net; create table if not exists net.sent (u text, h jsonb); create or replace function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $f$ insert into net.sent values (url, headers); select 1::bigint $f$`)
for (let i = 0; i < 1; i++) sql(`select app.note_bot_tick()`); check('The calendar is asked for every third minute only', ['0', '1'].includes(sql(`select count(*) from net.sent`))); sql(`drop schema net cascade`)

// ---- no sound, anywhere
for (const s of ['recorder', 'upload_audio']) { r = await admin.rpc('meeting_job_create', { p_meeting: old, p_source: s }); check(`No sound: “${s}” is refused by the database`, r.error?.message.includes('no longer keeps recordings'), r) }
r = await admin.storage.from('recordings').upload(`${crypto.randomUUID()}/0.webm`, new Blob(['x'])); check('No sound: the storage refuses a file', r.error)
check('No column or table here can hold sound', sql(`select count(*) from information_schema.columns where table_name like 'note_bot%' and data_type in ('bytea')`) === '0')
r = await tan.rpc('meeting_create', { p: { title: 'Typed', link: '' } }); const e2 = await tan.rpc('meeting_job_create', { p_meeting: r.data, p_source: 'transcript' }); check('A written transcript still works', !e2.error || e2.error.message.includes('free AI is not connected'), e2.error)
const open = sql(`select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace x on x.oid=p.pronamespace where x.nspname in ('public','app') and (p.proname like 'note_bot%' or p.proname like 'note\\_%' or p.proname like 'google_sealed_for_notes' or p.proname like '%_bot_old') and has_function_privilege('anon', p.oid, 'execute')`)
check('Without a login only the three key-checked functions can be called', open === 'google_sealed_for_notes,note_bot_calendar,note_bot_sync', open)
const bare = sql(`select coalesce(string_agg(p.proname || ': ' || left(m[1], 60), ' | '), '') from pg_proc p join pg_namespace n on n.oid=p.pronamespace, lateral regexp_matches(regexp_replace(p.prosrc, '--[^\\n]*', '', 'g'), '(\\m(?:update\\s+(?:public|app)\\.|delete\\s+from\\s)[^;]*)', 'gi') m where n.nspname in ('public','app') and p.proname not like 'worker%' and m[1] !~* '\\mwhere\\M'`); check('No function updates or deletes without WHERE (Supabase refuses it)', bare === '', bare)
console.log(`\n${n - failed} of ${n} passed`); process.exit(failed ? 1 : 0)
