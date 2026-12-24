// Note taker with Groq: who may record, hear and delete; parts, limits, retries, notes and tasks. Local stack + tests/mock-claude.mjs only.
// Run after tests/workspace.mjs, with the app started on :3000 (GROQ_API_KEY=local-test-key, GROQ_BASE_URL=http://127.0.0.1:4010).
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chunks, cleanNote, findQuote, makeTasks, matchOwner, tokens, toSegs, waitFrom } from '../src/lib/notes-ai.ts'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_ = '', NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON = '' } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
const opts = { auth: { persistSession: false, autoRefreshToken: false } }
let failed = 0, n = 0, r: any
const check = (name: string, ok: unknown, info: unknown = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 500)}`) }
const sql = (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
const as = async (e: string) => { const c = createClient(URL_, ANON, opts); const { error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw new Error(e + ': ' + error.message); return c }
const mock = async (p: string, b: unknown) => (await fetch('http://127.0.0.1:4010/' + p, { method: 'POST', body: JSON.stringify(b) })).text()
const last = async () => JSON.parse(await (await fetch('http://127.0.0.1:4010/_last')).text())
const sleep = (ms: number) => new Promise((s) => setTimeout(s, ms))

// ---- text helpers
const seg = (start: number, text: string) => ({ speaker: 'Speaker', start, text })
const long = Array.from({ length: 900 }, (_, i) => seg(i * 4, `We will call student number ${i} about the AML batch and note the answer in the CRM today.`))
const cs = chunks(long); check('Long meeting is split under the free limit', cs.length > 3 && cs.every((c) => tokens(c) <= 3400), cs.map(tokens))
check('…and nothing is lost', cs.join('').split('\n').filter(Boolean).length === 900)
const hi = chunks(Array.from({ length: 60 }, (_, i) => seg(i, 'कल सुबह दस बजे सभी विद्यार्थियों को फोन करना है और सूची अपडेट करनी है'.repeat(3)))); check('Hindi letters are counted as more', hi.length > 2 && hi.every((c) => tokens(c) <= 3400), hi.map(tokens))
check('One very long line is cut, not dropped', chunks([seg(0, 'word '.repeat(6000))]).every((c) => tokens(c) <= 3400))
let s: any = toSegs({ segments: [{ start: 1, end: 2, text: ' Hello team ', avg_logprob: -0.1 }, { start: 3, end: 4, text: ' Thank you.', avg_logprob: -1.5, no_speech_prob: 0.95 }, ...Array(5).fill({ start: 5, end: 6, text: 'ok ok' }), { start: 9, end: 9, text: ' ♪ ' }] }, 600)
check('Transcript lines: real time, silence and stuck repeats dropped', s.length === 3 && s[0].start === 601 && s[0].text === 'Hello team', s)
const team = [{ user_id: '1', name: 'Tanisha Rao' }, { user_id: '2', name: 'Sneha K' }, { user_id: '3', name: 'Sneha P' }]
check('Owner by first name; two Snehas → unsure', matchOwner('tanisha', team)?.user_id === '1' && matchOwner('Sneha', team) === null && matchOwner('not stated', team) === null)
check('Hindi quote found', findQuote('कल सुबह फोन करना है', ['…', 'Priya, कल सुबह फोन करना है।']) === 1)
const tk = makeTasks([{ task: 'Call', owner: 'Tanisha', deadline: 'Friday', quote: 'call me on [phone ending 10]' }, { task: 'Fake', owner: '', deadline: '', quote: 'nobody said this' }, { task: 'call', owner: '', deadline: '', quote: 'call me on [phone ending 10]' }], [seg(7, 'please call me on 98765 43210')], ['please call me on [phone ending 10]'], team)
check('Task needs a real quote; repeats dropped; the original line is kept', tk.length === 1 && tk[0].quote === 'please call me on 98765 43210' && tk[0].deadline === 'not stated' && tk[0].ts === 7, tk)
check('Odd AI answers are made safe', cleanNote(null).summary === '' && cleanNote({ summary: ['a', 'b'], decisions: 'x', action_items: [null, { task: 5 }] }).summary === 'a\nb' && cleanNote({ decisions: [{ decision: 'x', by: 'y' }] }).decisions[0] === 'x — y')
check('Wait time from Groq', waitFrom('12.3') === 15 && waitFrom(null) === 60 && waitFrom('abc', 9) === 9)

// ---- people and a meeting
const L = (u: string) => `${u}@login.naukrisala-crm.in`
const admin = await as('founder@test.naukrisala.in'), tan = await as(L('tanisha')), sneha = await as(L('sneha')), div = await as(L('divyanka')), anon = createClient(URL_, ANON, opts)
const U = Object.fromEntries((await admin.from('users').select('id,email')).data!.map((u) => [u.email.split('@')[0], u.id]))
const token = createHash('sha256').update('naukrisala-ai:local-test-key').digest('hex')
sql(`delete from app.secrets where key='ai_server'`)
sql(`update app_settings set value = value || '{"no_sound":false}' where key='note_taker'`) // the old recording path is switched off for everyone; its rules are still tested
const meet = async (title: string, vis = 'attendees') => { const x = await tan.rpc('meeting_create', { p: { title, platform: 'google_meet', attendees: [U.sneha], starts_at: new Date().toISOString(), visibility: vis } }); if (x.error) throw new Error(x.error.message); return x.data as string }
const M0 = await meet('Before AI'); check('Without the AI key: says so', (await tan.rpc('meeting_job_create', { p_meeting: M0, p_source: 'recorder' })).error?.message.includes('Brain AI') && (await tan.rpc('notes_ready')).data === false && sql(`select bot_status from meetings where id='${M0}'`) === 'not_connected')
await (async () => { // the app's own secret: same derivation as the server (groq + claude test keys)
  const both = createHash('sha256').update('naukrisala-ai:local-test-key|local-test-key').digest('hex'); const x = await admin.rpc('ai_connect', { p_secret: both }); if (x.error) throw new Error(x.error.message)
})(); const SECRET = createHash('sha256').update('naukrisala-ai:local-test-key|local-test-key').digest('hex')
check('AI connected → ready', (await sneha.rpc('notes_ready')).data === true && token !== SECRET)

const M = await meet('Daily team meeting')
r = await div.rpc('meeting_job_create', { p_meeting: M, p_source: 'recorder' }); check('Someone outside the meeting cannot record', r.error, r)
r = await sneha.rpc('meeting_job_create', { p_meeting: M, p_source: 'recorder' }); check('A guest cannot record', r.error?.message.includes('organiser'), r)
r = await anon.rpc('meeting_job_create', { p_meeting: M, p_source: 'recorder' }); check('Signed out cannot record', r.error)
r = await tan.rpc('meeting_job_create', { p_meeting: M, p_source: 'recorder' }); const J = r.data?.job; check('The organiser can', Boolean(J), r)

// ---- storage rules (checked in the database as each person)
const can = (who: string, q: string) => { try { return sql(`begin; set local role authenticated; set local request.jwt.claims = '${JSON.stringify({ sub: U[who], role: 'authenticated' })}'; ${q}; rollback;`) } catch (e) { return 'ERR ' + String((e as { stderr?: string }).stderr).split('\n')[0] } }
const ins = (f: string) => `insert into storage.objects (bucket_id, name) values ('recordings', '${f}') returning 'in'`
check('Organiser may add a part to her own open recording', can('tanisha', ins(`${J}/0.webm`)).includes('in'), can('tanisha', ins(`${J}/0.webm`)))
check('Others may not', [can('sneha', ins(`${J}/0.webm`)), can('divyanka', ins(`${J}/0.webm`)), can('founder', ins(`${J}/0.webm`))].every((x) => /row-level|violates/.test(x)))
check('No made-up folder', /row-level/.test(can('tanisha', ins(`x/0.webm`))) && /row-level/.test(can('tanisha', ins(`0.webm`))))
sql(`insert into storage.objects (bucket_id, name) values ('recordings', '${J}/0.webm')`)
const hear = (who: string) => can(who, `select 'n=' || count(*) from storage.objects where bucket_id='recordings'`)
check('Only people of the meeting can open the sound', hear('tanisha').includes('n=1') && hear('sneha').includes('n=1') && hear('founder').includes('n=1') && hear('divyanka').includes('n=0'), [hear('tanisha'), hear('sneha'), hear('founder'), hear('divyanka')])

sql(`set session_replication_role=replica; delete from storage.objects where bucket_id='recordings' and name='${J}/0.webm'`)

// ---- parts
const audio = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=300:duration=3', '-c:a', 'libopus', '-b:a', '32k', '-f', 'webm', '-'], { maxBuffer: 1e8 })
const put = async (c: typeof tan, job: string, i: number, ext = 'webm') => {
  const path = `${job}/${i}.${ext}`; const up = await c.storage.from('recordings').upload(path, new Blob([audio], { type: 'audio/webm' }), { contentType: 'audio/webm' }); if (up.error) return up
  const { data } = await c.storage.from('recordings').createSignedUrl(path, 600)
  return c.rpc('meeting_part_add', { p_job: job, p_n: i, p_path: path, p_bytes: audio.length, p_start: i * 600, p_seconds: 600, p_url: data!.signedUrl })
}
r = await put(tan, J, 0); check('Part 1 saved', r.data?.ok, r)
r = await sneha.rpc('meeting_part_add', { p_job: J, p_n: 1, p_path: `${J}/1.webm`, p_bytes: 5, p_start: 0, p_seconds: 5, p_url: 'http://x' }); check('Another person cannot add a part', r.error)
for (const [what, a] of Object.entries({ 'another folder': { p_path: `${M}/1.webm` }, 'path tricks': { p_path: `${J}/../1.webm` }, 'too long': { p_seconds: 1701 }, 'too big': { p_bytes: 27000000 }, 'too many': { p_n: 48 } })) check(`Part refused: ${what}`, (await tan.rpc('meeting_part_add', { p_job: J, p_n: 1, p_path: `${J}/1.webm`, p_bytes: 5, p_start: 0, p_seconds: 5, p_url: 'http://x', ...a })).error)
r = await tan.rpc('meeting_job_ready', { p_job: J, p_parts: 2 }); check('Cannot finish while a part is missing', r.error?.message.includes('not been saved'), r)
await put(tan, J, 1); r = await tan.rpc('meeting_job_ready', { p_job: J, p_parts: 2 }); check('Finish with all parts', !r.error && sql(`select status from meeting_jobs where id='${J}'`) === 'queued', r)
r = await put(tan, J, 2); check('Closed recording takes no more parts', r.error, r)
check('Private link and path are not readable by people', (await tan.schema('app' as never).from('meeting_parts').select('*')).error)

// ---- only the CRM server can process
for (const [f, a] of Object.entries({ notes_claim: {}, notes_result: { p_job: J, p_transcript: [], p_notes: {}, p_tasks: [] }, notes_part_done: { p_job: J, p_n: 0, p_segments: [] }, notes_fail: { p_job: J, p_error: 'x' }, notes_wait: { p_job: J, p_seconds: 5 }, notes_note_done: { p_job: J, p_i: 0, p_total: 1, p_note: {} } })) check(`${f}: wrong secret refused`, (await admin.rpc(f, { p_secret: 'x'.repeat(64), ...a })).error?.code === '42501')
check('Cleaner functions closed to people', (await admin.rpc('recording_deletes_next')).error && (await anon.rpc('recording_deletes_done', { p_paths: [] })).error && (await tan.rpc('recordings_stored')).error && (await admin.rpc('recordings_stored')).data === audio.length * 2)
const run = async (key?: string) => { const k = key ?? 'a'.repeat(40) + Math.random().toString(16).slice(2, 10).padEnd(8, '0'); if (!key) sql(`insert into app.notes_tick_keys (key) values ('${k}')`); return (await fetch('http://localhost:3000/api/notes/run', { method: 'POST', headers: { 'x-notes-key': k }, redirect: 'manual' })).status }
check('Run address refuses strangers', (await fetch('http://localhost:3000/api/notes/run', { method: 'POST', redirect: 'manual' })).status === 401 && await run('b'.repeat(48)) === 401)
sql(`insert into app.notes_tick_keys values ('${'c'.repeat(48)}', now() - interval '6 minutes')`); check('An old key does not work', await run('c'.repeat(48)) === 401)
const until = async (q: string, v: string, sec = 25) => { for (let i = 0; i < sec * 4; i++) { if (sql(q) === v) return true; await sleep(250) } return false }
const st = (j: string) => `select status from meeting_jobs where id='${j}'`

// ---- limits
await mock('_full', ['whisper-large-v3']); check('Run starts', await run() === 202)
check('Finished: notes ready', await until(st(J), 'done'), sql(`select row_to_json(j) from meeting_jobs j where id='${J}'`))
let l = await last(); check('First speech model full → the second one', l.audio.filter((a: any) => a.model === 'whisper-large-v3-turbo').length === 2 && l.audio[0].format === 'verbose_json' && l.audio[0].prompt.includes('AML') && l.audio[0].prompt.includes('Tanisha') && l.audio[0].name === '0.webm' && l.audio[0].bytes > audio.length, l.audio)
const said = l.calls.filter((c: any) => c.body.response_format).at(-1).body.messages.at(-1).content
check('Phone numbers are hidden from the notes AI', said.includes('[phone ending 10]') && !said.includes('43210'), said)
const note = JSON.parse(sql(`select row_to_json(x) from meeting_notes x where meeting_id='${M}'`))
check('Transcript: both parts in order with real times', note.transcript.length === 4 && note.transcript[2].start === 601 && note.transcript[1].text.includes('98765 43210') && !JSON.stringify(note.transcript).includes('Thank you'), note.transcript)
check('Summary, decisions, open questions saved', note.summary.includes('batch date') && note.decisions.length === 1 && note.open_questions.length === 1, note)
const tasks = JSON.parse(sql(`select json_agg(t order by title) from tasks t where source_meeting_id='${M}'`))
check('Two real tasks, the invented one dropped', tasks.length === 2 && !JSON.stringify(tasks).includes('Invented'), tasks.map((t: any) => t.title))
check('Tasks wait for approval; owner and date matched; unsure one goes to Admin with a flag', tasks.every((t: any) => t.approval_status === 'pending') && tasks[0].assignee_id === U.tanisha && tasks[0].needs_confirmation === false && tasks[1].assignee_id === U.founder && tasks[1].needs_confirmation === true && tasks[1].due_at === null, tasks)
check('Admin is told', Number(sql(`select count(*) from notifications where title like '%Notes ready: Daily team meeting%' and user_id='${U.founder}'`)) === 1)
check('Leftovers cleaned: no private links or half notes kept', sql(`select count(*) from app.meeting_parts where url is not null or segments <> '[]'`) === '0' && sql(`select count(*) from app.note_parts`) === '0')
r = await sneha.rpc('meeting_recording_parts', { p_meeting: M }); check('Guest can play both parts', r.data?.length === 2, r); check('Outsider cannot', (await div.rpc('meeting_recording_parts', { p_meeting: M })).error)

// both speech models full → waits for the time Groq gives, then continues
const make = async (title: string, parts = 1, src = 'upload_audio') => { const m = await meet(title); const j = (await tan.rpc('meeting_job_create', { p_meeting: m, p_source: src, p_file: 'a.mp3', p_size: 5 })).data.job; for (let i = 0; i < parts; i++) await put(tan, j, i); await tan.rpc('meeting_job_ready', { p_job: j, p_parts: parts }); return [m, j] }
await mock('_full', ['whisper-large-v3', 'whisper-large-v3-turbo'])
const [, J2] = await make('Limit test'); await run(); await until(`select stage from meeting_jobs where id='${J2}'`, 'Waiting for the free limit to reset')
const wait = Number(sql(`select extract(epoch from next_run_at - now()) from meeting_jobs where id='${J2}'`)); check('Limit full → waits as long as Groq says, nothing fails', wait > 850 && wait < 905 && sql(st(J2)) === 'processing' && sql(`select attempts from meeting_jobs where id='${J2}'`) === '0', wait)
await mock('_full', []); await run(); await sleep(800); check('Not touched before its time', sql(st(J2)) === 'processing')
sql(`update meeting_jobs set next_run_at=now() where id='${J2}'`); await run(); check('Continues by itself after', await until(st(J2), 'done'))
// text models: limit and broken answer
await mock('_full', ['openai/gpt-oss-120b']); await mock('_broken', 1); const [, J3] = await make('Writer test'); await run(); check('Notes: full model, then a broken answer → third model answers', await until(st(J3), 'done') && sql(`select ai_version->>'model' from meeting_notes n join meeting_jobs j on j.meeting_id=n.meeting_id where j.id='${J3}'`) !== '', sql(st(J3))); await mock('_full', [])
// failures
await mock('_hear', { segments: [] }); const [M4, J4] = await make('Silence'); await run(); check('Silence → clear reason, nothing invented', await until(st(J4), 'failed') && sql(`select error from meeting_jobs where id='${J4}'`).startsWith('No speech') && sql(`select count(*) from tasks where source_meeting_id='${M4}'`) === '0')
check('Organiser and Admin are told', sql(`select count(*) from notifications where title like '%could not be made: Silence'`) === '2')
await mock('_hear', { status: 400 }); const [, J5] = await make('Bad file'); await run(); check('Unreadable file → clear reason', await until(st(J5), 'failed') && sql(`select error from meeting_jobs where id='${J5}'`).includes('MP3'))
await mock('_hear', { status: 500 }); const [, J6] = await make('Service down'); await run(); check('Service down → tries again later', await until(`select attempts::text from meeting_jobs where id='${J6}'`, '1') && sql(st(J6)) === 'processing')
for (let i = 2; i < 5; i++) { sql(`update meeting_jobs set next_run_at=now() where id='${J6}'`); await run(); await until(`select (attempts >= ${i} or status='failed')::text from meeting_jobs where id='${J6}'`, 'true') }
check('…and gives up after four tries', sql(st(J6)) === 'failed'); await mock('_hear', null)
check('Guest cannot press Try again', (await sneha.rpc('meeting_job_retry', { p_job: J6 })).error); r = await tan.rpc('meeting_job_retry', { p_job: J6 }); await run(); check('Try again works without uploading again', !r.error && await until(st(J6), 'done'), r)
// a link that is not our storage is never opened
const [, J7] = await make('Foreign link'); sql(`update app.meeting_parts set url='http://169.254.169.254/latest' where job_id='${J7}'`); const seen = (await last()).audio.length; await run(); check('A foreign address is refused', await until(st(J7), 'failed') && (await last()).audio.length === seen)
// transcript only, and long meeting in several pieces
const M8 = await meet('Transcript only'); const sv = await tan.rpc('meeting_save_notes', { p_id: M8, p: { transcript: long.map((x, i) => (i === 3 ? { ...x, text: 'Tanisha will call the demo list and batch 9 starts Monday.' } : x)) } })
if (sv.error) check('transcript saved', false, sv); r = await tan.rpc('meeting_job_create', { p_meeting: M8, p_source: 'transcript', p_file: 'x.vtt' }); check('Transcript job made', r.data?.job, r); await run(); check('Long transcript: written in pieces and joined', await until(st(r.data.job), 'done', 40) && Number(sql(`select count(*) from tasks where source_meeting_id='${M8}'`)) >= 1, sql(`select row_to_json(j) from meeting_jobs j where id='${r.data?.job}'`))
// two runs at once never do the same work twice
const [M9, J9] = await make('Two at once', 3); await Promise.all([run(), run(), run()]); await until(st(J9), 'done'); await sleep(500); check('Three runs at once: each task once', sql(`select count(*) from tasks where source_meeting_id='${M9}'`) === '2')

// ---- discard, interrupted, delete, retention, space
const M10 = await meet('Discard'); const J10 = (await tan.rpc('meeting_job_create', { p_meeting: M10, p_source: 'recorder' })).data.job; await put(tan, J10, 0)
r = await admin.rpc('meeting_remove_bot', { p_id: M10, p_scope: 'this', p_keep: false }); r = await put(tan, J10, 1); check('Admin discarded it: the browser is told', r.data?.discarded, r)
await tan.rpc('meeting_job_cancel', { p_job: J10 }); check('Thrown away: the file is queued for deletion, nothing sent to the AI', sql(`select count(*) from app.recording_deletes where path='${J10}/0.webm'`) === '1' && sql(st(J10)) === 'failed')
const M11 = await meet('Interrupted'); const J11 = (await tan.rpc('meeting_job_create', { p_meeting: M11, p_source: 'recorder' })).data.job; await put(tan, J11, 0)
r = await admin.rpc('meeting_job_ready', { p_job: J11, p_parts: null, p_partial: true }); await run(); check('Interrupted recording: notes from the saved part, marked partial', !r.error && await until(st(J11), 'done') && sql(`select partial_at is not null from meetings where id='${M11}'`) === 't', r)
r = await admin.rpc('meeting_delete', { p_id: M11, p_what: 'recording' }); check('Admin deletes a recording: file goes, notes stay', !r.error && sql(`select count(*) from app.recording_deletes where path='${J11}/0.webm'`) === '1' && sql(`select summary is not null from meeting_notes where meeting_id='${M11}'`) === 't' && sql(`select recording_url is null from meetings where id='${M11}'`) === 't', r)
r = await admin.rpc('meeting_delete', { p_id: M9, p_what: 'all' }); check('Deleting a meeting takes its three files', !r.error && sql(`select count(*) from app.recording_deletes where path like '${J9}/%'`) === '3', r)
check('Manager cannot delete recordings', (await tan.rpc('meeting_delete', { p_id: M, p_what: 'recording' })).error)
sql(`update meeting_jobs set finished_at=now()-interval '181 days' where id='${J2}'`); sql(`select app.recordings_sweep()`); check('Old recording deleted after 180 days, newer stays', sql(`select count(*) from app.meeting_parts where job_id='${J2}'`) === '0' && sql(`select count(*) from app.meeting_parts where job_id='${J}'`) === '2')
sql(`select app.recordings_sweep(${audio.length * 2})`); check('Space full: oldest first until it fits', Number(sql(`select sum(bytes) from app.meeting_parts p join meeting_jobs j on j.id=p.job_id where j.status='done'`) || 0) <= audio.length * 2 && sql(`select count(*) from audit_log where changes->>'why'='storage_full'`) !== '0')
const M12 = await meet('Never finished'); const J12 = (await tan.rpc('meeting_job_create', { p_meeting: M12, p_source: 'recorder' })).data.job; sql(`update meeting_jobs set created_at=now()-interval '4 days' where id='${J12}'`); sql(`select app.recordings_sweep()`); check('Unfinished recording closed after 3 days', sql(st(J12)) === 'failed' && sql(`select bot_status from meetings where id='${M12}'`) === 'left')
// nobody works on it
const [, J13] = await make('Key changed'); sql(`update meeting_jobs set next_run_at=now()-interval '25 minutes' where id='${J13}'`); sql(`create schema if not exists net; create or replace function net.http_post(url text, body jsonb, headers jsonb) returns bigint language plpgsql as $x$ begin create table if not exists net.sent(u text, k text); insert into net.sent values (url, headers->>'x-notes-key'); return 1; end $x$`)
sql(`select app.notes_tick()`); sql(`select app.notes_tick()`); check('Stuck job: Admin told once; each wake uses a new key', sql(`select count(*) from notifications where title='Meeting notes are waiting'`) === '1' && sql(`select count(distinct k)::text || (bool_and(u = 'https://naukrisala-crm.vercel.app/api/notes/run'))::text from net.sent`) === '2true')
await run(sql(`select k from net.sent limit 1`)); check('…and it still finishes when woken', await until(st(J13), 'done'))
sql(`truncate net.sent`); sql(`select app.notes_tick()`); check('Nothing waiting → the CRM is not woken', sql(`select count(*) from net.sent`) === '0'); sql(`drop schema net cascade`)
console.log(`\n${n - failed}/${n} passed`); process.exit(failed ? 1 : 0)
