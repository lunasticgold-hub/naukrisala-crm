// Undo a finished task (migration 0026). Local stack only. Run after tests/workspace.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_ = '', NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON = '' } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
let failed = 0, n = 0, r: any
const check = (name: string, ok: unknown, info: unknown = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 400)}`) }
const sql = (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
const cl = () => createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } })
const as = async (e: string) => { const c = cl(); const { error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw error; return c }
const L = (u: string) => `${u}@login.naukrisala-crm.in`
const abhi = await as('founder@test.naukrisala.in'), tan = await as(L('tanisha')), div = await as(L('divyanka')), sne = await as(L('sneha'))
const id = (x: string) => sql(`select id from users where full_name='${x}'`), st = (t: string) => sql(`select status||'/'||progress_percent||'/'||coalesce(completed_at::text,'-') from tasks where id='${t}'`)
const make = async (o = {}) => (await abhi.rpc('task_create', { p: { title: 'Undo test', assignee_id: id('Divyanka'), ...o } })).data.id as string
const set = (c: any, t: string, s: string, x?: string) => c.rpc('task_set_status', { p_id: t, p_status: s, p_text: x ?? null }), undo = (c: any, t: string) => c.rpc('task_undo', { p_id: t })
let t = await make(); await set(div, t, 'completed'); check('Done shows 100%', st(t).startsWith('completed/100/')); r = await undo(div, t); check('She undoes her own task: not started, 0%, no finish time', !r.error && r.data === 'todo' && st(t) === 'todo/0/-', [r, st(t)])
await div.rpc('task_set_progress', { p_id: t, p_percent: 60 }); const was = st(t); await set(div, t, 'completed'); r = await Promise.all([undo(div, t), undo(div, t)]); check('Work at 60% comes back at 60%, also with two quick taps', was.includes('/60/') && st(t) === was && r.every((x: any) => !x.error), [was, st(t)])
await set(div, t, 'completed'); check('Sneha cannot undo it', (await undo(sne, t)).error && st(t).startsWith('completed')); check('Not without login', (await undo(cl(), t)).error); check('Tanisha can', !(await undo(tan, t)).error && st(t) === was); await set(div, t, 'completed'); check('Abhigyan can', !(await undo(abhi, t)).error && st(t) === was)
check('Undo on an open task changes nothing', (await undo(div, t)).data === 'in_progress' && st(t) === was, st(t))
t = await make({ proof_required: true }); await set(div, t, 'completed', 'https://p.example/1'); await set(abhi, t, 'completed'); r = await undo(abhi, t); check('Approved proof goes back to review, proof kept', r.data === 'submitted' && sql(`select proof from tasks where id='${t}'`) === 'https://p.example/1' && st(t).startsWith('submitted'), r)
t = await make(); await set(div, t, 'completed'); await set(div, t, 'todo'); check('Reopening the old way also clears the 100%', st(t) === 'todo/0/-', st(t))
sql(`update tasks set done_from=null where id='${t}'`); await set(div, t, 'completed'); sql(`update tasks set done_from=null where id='${t}'`); check('A task finished before this change can be undone', (await undo(div, t)).data === 'todo' && st(t) === 'todo/0/-', st(t))
await set(div, t, 'completed'); check('It can be finished again', st(t).startsWith('completed/100/')); check('It is written in the history', Number(sql(`select count(*) from activities where summary='Marked not done: Undo test'`)) > 0 || Number(sql(`select count(*) from lead_activities where summary='Marked not done: Undo test'`)) > 0)
console.log(`\n${n - failed} of ${n} passed`); process.exit(failed ? 1 : 0)
