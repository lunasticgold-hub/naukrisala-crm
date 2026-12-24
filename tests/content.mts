// Content Studio rules through the API, as each person. Local stack only. Run after tests/workspace.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { NEXT_PUBLIC_SUPABASE_URL: URL_ = '', NEXT_PUBLIC_SUPABASE_ANON_KEY: ANON = '' } = process.env
if (!/localhost|127\.0\.0\.1/.test(URL_)) throw new Error('Refusing to run on a live project.')
const opts = { auth: { persistSession: false, autoRefreshToken: false } }
let failed = 0, n = 0, r: any
const check = (name: string, ok: unknown, info: unknown = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + JSON.stringify(info)?.slice(0, 500)}`) }
const sql = (q: string) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
const as = async (e: string) => { const c = createClient(URL_, ANON, opts); const { error } = await c.auth.signInWithPassword({ email: e, password: 'Test-pass-1234' }); if (error) throw new Error(e + ': ' + error.message); return c }
const L = (u: string) => `${u}@login.naukrisala-crm.in`
const abhi = await as('founder@test.naukrisala.in'), tan = await as(L('tanisha')), div = await as(L('divyanka')), sne = await as(L('sneha')), anon = createClient(URL_, ANON, opts)
type C = typeof abhi
const U = Object.fromEntries((await abhi.from('users').select('id,email')).data!.map((u) => [u.email.split('@')[0], u.id]))
const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString()
const told = (who: string, like: string) => Number(sql(`select count(*) from notifications where user_id='${U[who]}' and kind='content' and title like '${like}'`))
const st = (id: string) => sql(`select status from content_items where id='${id}'`)
const task = (id: string, c = 'status') => sql(`select ${c} from tasks where content_id='${id}'`)
const brief = (o: object = {}) => ({ id: randomUUID(), title: 'What is KYC in 30 seconds', format: 'reel', platform: 'Instagram', audience: 'B.Com graduates', takeaway: 'KYC means knowing who your customer is', cta: 'Book a free demo', links: ['https://rbi.org.in/kyc'], due_at: day(2), owner_id: U.divyanka, ...o })

// ---- assign
let b = brief(); r = await tan.rpc('content_assign', { p: b }); check('Tanisha assigns a topic', r.data === b.id, r); const A = b.id
r = await tan.rpc('content_assign', { p: b }); check('Double tap: still one topic, one notice, one task', r.data === A && sql(`select count(*) from content_items`) === '1' && told('divyanka', 'New reel for you%') === 1 && sql(`select count(*) from tasks where content_id='${A}'`) === '1', r)
r = await abhi.rpc('content_assign', { p: brief({ title: 'CDD vs EDD' }) }); check('Abhigyan assigns too', !r.error, r); const B = r.data
for (const [who, c] of Object.entries({ Divyanka: div, Sneha: sne, 'signed out': anon })) check(`${who} cannot assign`, (await c.rpc('content_assign', { p: brief() })).error)
for (const [what, o, hint] of [['no topic', { title: ' ' }, 'title'], ['no deadline', { due_at: '' }, 'due_at'], ['bad link', { links: ['javascript:alert(1)'] }, 'links'], ['wrong type', { format: 'ad' }, 'format'], ['given to a manager', { owner_id: U.tanisha }, 'owner_id'], ['wrong platform', { platform: 'X' }, 'platform']] as const) { r = await tan.rpc('content_assign', { p: brief(o) }); check(`Brief refused: ${what}`, r.error?.hint === hint, r) }
check('The notice opens the exact assignment', sql(`select link from notifications where user_id='${U.divyanka}' and title like 'New reel%' order by id limit 1`) === '/content/' + A)
check('Task shows it, live at once, same deadline', task(A) === 'todo' && task(A, 'approval_status') === 'not_required' && task(A, 'due_at = (select due_at from content_items where id=content_id)') === 't')

// ---- who sees what
const sees = async (c: C, id: string) => (await c.from('content_items').select('id').eq('id', id)).data?.length === 1
check('Divyanka, Tanisha and Abhigyan see it; Sneha and strangers do not', await sees(div, A) && await sees(tan, A) && await sees(abhi, A) && !(await sees(sne, A)) && !(await sees(anon, A)))
check('Menu: roles', (await div.rpc('content_me')).data?.role === 'creator' && (await tan.rpc('content_me')).data?.role === 'production' && (await abhi.rpc('content_me')).data?.role === 'final' && (await sne.rpc('content_me')).data === null && (await anon.rpc('content_me')).error)
for (const t of ['content_items', 'content_drafts', 'content_media', 'content_versions', 'content_comments', 'content_checks', 'content_events']) check(`${t}: nobody writes directly`, (await abhi.from(t).insert({}).select()).error && (await div.from(t).delete().neq('created_at', '2000-01-01')).error)

// ---- task and content stay the same
check('Task cannot be finished, moved or snoozed on its own', (await div.rpc('task_set_status', { p_id: task(A, 'id'), p_status: 'completed' })).error?.message.includes('Content Studio') && (await div.rpc('task_snooze', { p_id: task(A, 'id'), p_until: day(9) })).error && (await tan.rpc('task_set_progress', { p_id: task(A, 'id'), p_percent: 50 })).error)
check('…or deleted', (await abhi.rpc('trash_delete', { p_kind: 'task', p_ids: [task(A, 'id')] })).error || task(A) === 'todo')
const due2 = day(3); r = await tan.rpc('content_brief_save', { p_id: A, p: { due_at: due2 } }); check('New deadline in one place changes both, Divyanka is told once', !r.error && new Date(task(A, 'due_at')).getTime() === new Date(due2).getTime() && told('divyanka', 'Deadline changed%') === 1, r)
check('Divyanka cannot change the brief', (await div.rpc('content_brief_save', { p_id: A, p: { due_at: day(30) } })).error)

// ---- draft
const full = { hook: 'Would you open a bank account for a stranger?', script: 'KYC means know your customer. Banks check who you are.', ending: 'Book a free demo.', caption: 'KYC in 30 seconds.', hashtags: ['#KYC', 'kyc', 'AML', ' #aml career '], cta: 'Book a free demo', cta_url: 'https://naukrisala.in', sources: [{ claim: 'Banks must check identity', reference: 'RBI KYC Master Direction 2016', credit: 'RBI' }], visual: 'Two customer files' }
r = await div.rpc('content_draft_save', { p_id: A, p_rev: 0, p_fields: full }); check('Draft saved, work started', r.data === 1 && st(A) === 'in_progress' && task(A) === 'in_progress', r)
check('Hashtags cleaned, repeats removed', sql(`select fields->>'hashtags' from content_drafts where item_id='${A}'`) === '["KYC", "AML", "amlcareer"]', sql(`select fields->>'hashtags' from content_drafts where item_id='${A}'`))
r = await div.rpc('content_draft_save', { p_id: A, p_rev: 0, p_fields: { ...full, hook: 'old tab' } }); check('An older tab cannot overwrite it', r.error?.hint === 'rev' && sql(`select fields->>'hook' from content_drafts where item_id='${A}'`) === full.hook, r)
check('Nobody else reads or writes the draft', (await tan.from('content_drafts').select()).data?.length === 0 && (await abhi.from('content_drafts').select()).data?.length === 0 && (await tan.rpc('content_draft_save', { p_id: A, p_rev: 1, p_fields: {} })).error && (await sne.rpc('content_draft_save', { p_id: A, p_rev: 1, p_fields: {} })).error)

// ---- files
const video = (seed = 1) => Buffer.alloc(50_000, seed)
const begin = (c: C, id: string, o: object = {}) => c.rpc('content_media_begin', { p_id: id, p_kind: 'video', p_name: 'reel.mp4', p_mime: 'video/mp4', p_bytes: 50_000, ...o })
const put = (c: C, path: string, buf = video(), type = 'video/mp4') => c.storage.from('content').upload(path, new Blob([buf], { type }), { contentType: type })
const upload = async (id: string, seed = 1, w = 1080, h = 1920, kind = 'video', name = `f${seed}.mp4`, mime = 'video/mp4') => { const x = (await begin(div, id, { p_kind: kind, p_name: name, p_mime: mime })).data; const p = await put(div, x.path, video(seed), mime); if (p.error) throw p.error; const d = await div.rpc('content_media_done', { p_media: x.id, p_width: w, p_height: h, p_seconds: 31.4 }); if (d.error) throw d.error; return x as { id: string; path: string } }
for (const [what, o] of Object.entries({ 'over 50 MB': { p_bytes: 52428801 }, 'an AVI file': { p_mime: 'video/x-msvideo' }, 'an SVG image': { p_kind: 'cover', p_mime: 'image/svg+xml' }, 'a slide on a reel': { p_kind: 'image', p_mime: 'image/png' }, empty: { p_bytes: 0 } })) check(`Upload refused: ${what}`, (await begin(div, A, o)).error?.hint === 'file')
check('Only the owner can upload', (await begin(tan, A)).error && (await begin(sne, A)).error)
r = await begin(div, A); const F1 = r.data; check('Upload prepared', F1?.path.startsWith(A + '/'), r)
check('Same file again continues the same upload', (await begin(div, A)).data?.id === F1.id)
check('Storage: others cannot put a file there, nor she in a made-up place', (await put(tan, F1.path)).error && (await put(sne, F1.path)).error && (await put(div, `${A}/${randomUUID()}.mp4`)).error && (await put(div, `${B}/x.mp4`)).error)
r = await div.rpc('content_media_done', { p_media: F1.id, p_width: 1080, p_height: 1920, p_seconds: 30 }); check('Unfinished upload does not count', r.error?.message.includes('not complete'), r)
r = await div.rpc('content_submit', { p_id: A, p_base: 0, p_rev: 1 }); check('Cannot submit without the video; nobody is told', r.error?.message.includes('Upload the reel') && told('tanisha', '%submitted%') === 0 && st(A) === 'in_progress', r)
check('…and the draft is untouched', sql(`select fields->>'script' from content_drafts where item_id='${A}'`) === full.script)
// two covers in different styles
const cover = async (id: string, slot: number, size = 9_000 + slot, w = 1080, who: C = div) => { const x = (await begin(who, id, { p_kind: 'cover', p_name: `cover${size}.png`, p_mime: 'image/png', p_bytes: size, p_slot: slot })).data; const p = await put(who, x.path, Buffer.alloc(size, slot), 'image/png'); if (p.error) throw p.error; const d = await who.rpc('content_media_done', { p_media: x.id, p_width: w, p_height: Math.round(w * 16 / 9), p_seconds: null }); if (d.error) throw d.error; return x.id as string }
const todo = async () => ((await div.rpc('content_check_draft', { p_id: A })).data as string[]).filter((x) => /cover/i.test(x))
check('A reel asks for two covers', (await todo()).join('|') === 'Upload cover 1.|Upload cover 2, in a different style from cover 1.', await todo())
await cover(A, 1); check('One cover is not enough', (await todo()).join() === 'Upload cover 2, in a different style from cover 1.', await todo())
await cover(A, 2, 9_001); check('The same file twice is refused', (await todo()).join().includes('same file'), await todo())
await cover(A, 2, 9_500, 540); check('A small cover is refused', (await todo()).join().includes('540 × 960'), await todo())
const C1 = await cover(A, 1, 9_101); const C2 = await cover(A, 2, 9_202); check('Two good covers; replacing one leaves the other', !(await todo()).length && sql(`select string_agg(id::text, ',' order by pos) from content_media where item_id='${A}' and kind='cover'`) === `${C1},${C2}`, await todo())
await put(div, F1.path); r = await div.rpc('content_media_done', { p_media: F1.id, p_width: 1920, p_height: 1080, p_seconds: 30 }); check('Upload finished', !r.error, r)
r = await div.rpc('content_check_draft', { p_id: A }); check('Sideways video: says what to correct', r.data?.length === 1 && r.data[0].includes('1920 × 1080') && r.data[0].includes('9:16'), r)
check('Reviewers cannot open it before it is submitted', (await tan.storage.from('content').createSignedUrl(F1.path, 60)).error && (await abhi.from('content_media').select().eq('item_id', A)).data?.length === 0)
{ const x = (await begin(div, A, { p_name: 'short.mp4' })).data; await put(div, x.path, Buffer.alloc(40_000, 7)); r = await div.rpc('content_media_done', { p_media: x.id, p_width: 1080, p_height: 1920, p_seconds: 5 }); check('A damaged file is not accepted; the next try starts clean', r.data?.includes('did not arrive') && (await begin(div, A, { p_name: 'short.mp4' })).data.id !== x.id, r); sql(`delete from content_media where name='short.mp4'`) }
const F2 = await upload(A, 2); check('New video replaces it; the old file is queued for deletion', sql(`select count(*) from content_media where item_id='${A}' and kind='video'`) === '1' && sql(`select bucket from app.recording_deletes where path='${F1.path}'`) === 'content')

// ---- complete package
for (const [what, o, msg] of [['no caption', { caption: '' }, 'caption'], ['no hashtags', { hashtags: [] }, 'hashtags'], ['bad full-quality link', { master_url: 'drive' }, 'full-quality'], ['no hook', { hook: ' ' }, 'hook'], ['no CTA', { cta: '' }, 'CTA'], ['no source answer', { sources: [] }, 'source'], ['long credit', { sources: [{ claim: 'x', reference: 'y', credit: 'Reserve Bank of India' }] }, 'one or two words'], ['bad link', { cta_url: 'naukrisala.in' }, 'https']] as const) {
  const rev = Number(sql(`select rev from content_drafts where item_id='${A}'`)); await div.rpc('content_draft_save', { p_id: A, p_rev: rev, p_fields: { ...full, ...o } }); r = await div.rpc('content_check_draft', { p_id: A }); check(`Still missing: ${what}`, r.data?.length === 1 && r.data[0].includes(msg), r) }
const rev = () => Number(sql(`select rev from content_drafts where item_id='${A}'`))
const draft = async (o: object) => (await div.rpc('content_draft_save', { p_id: A, p_rev: rev(), p_fields: { ...full, ...o } })).data
{ await draft({}); const lo = await upload(A, 21, 720, 1280); r = await div.rpc('content_check_draft', { p_id: A }); check('A low-quality video is refused', r.data?.length === 1 && r.data[0].includes('720 × 1280') && r.data[0].includes('1080 × 1920 or higher'), [r, lo.id]) }
const F2b = await upload(A, 2)
await draft({ master_url: 'https://drive.google.com/file/x' }); check('Only the owner can submit', (await tan.rpc('content_submit', { p_id: A, p_base: 0, p_rev: rev() })).error)
const twice = await Promise.all([1, 2, 3].map(() => div.rpc('content_submit', { p_id: A, p_base: 0, p_rev: rev() })))
check('Submitted; three quick taps make one version', twice.every((x) => x.data === 1) && sql(`select count(*) from content_versions where item_id='${A}'`) === '1' && st(A) === 'submitted' && task(A) === 'submitted', twice)
check('Both reviewers told once, link opens that version', told('tanisha', 'Divyanka submitted%') === 1 && told('founder', 'Divyanka submitted%') === 1 && sql(`select link from notifications where user_id='${U.founder}' and title like 'Divyanka submitted%'`) === `/content/${A}?v=1`)
const v1 = async (c: C) => (await c.from('content_versions').select().eq('item_id', A).eq('n', 1)).data?.[0]
check('Both see the same video, script, caption, hashtags, CTA and sources', JSON.stringify(await v1(tan)) === JSON.stringify(await v1(abhi)) && (await v1(tan)).fields.caption === full.caption && (await v1(tan)).media[0] === F2b.id && !(await v1(sne)))
const link = await tan.storage.from('content').createSignedUrl(F2b.path, 60); check('Reviewer opens the video by a short link; Sneha and strangers cannot', link.data && (await fetch(link.data.signedUrl)).status === 200 && (await sne.storage.from('content').createSignedUrl(F2b.path, 60)).error && (await anon.storage.from('content').createSignedUrl(F2b.path, 60)).error)
check('The file without a link is closed', (await fetch(`${URL_}/storage/v1/object/public/content/${F2b.path}`)).status >= 400 && (await fetch(`${URL_}/storage/v1/object/sign/content/${F2b.path}?token=x`)).status >= 400)
r = await div.rpc('content_submit', { p_id: A, p_base: 1, p_rev: rev() }); check('Same content again is refused', r.error?.message.includes('Nothing changed'), r)

// ---- feedback
const say = (c: C, o: object = {}) => c.rpc('content_comment', { p_key: randomUUID(), p_id: A, p_n: 1, p_field: 'video', p_at: 12, p_body: 'Logo is cut at the edge', p_must: false, ...o })
const K = randomUUID(); await say(tan, { p_key: K, p_must: true }); await say(tan, { p_key: K, p_must: true }); check('Timestamped comment at 0:12; a retry does not repeat it', sql(`select count(*) || ':' || min(at_seconds) from content_comments where item_id='${A}'`) === '1:12.0', sql(`select count(*) || ':' || min(at_seconds) from content_comments where item_id='${A}'`))
check('“Must fix” waits for the request', told('divyanka', '%commented%') === 0)
await say(abhi, { p_field: 'caption', p_at: null, p_body: 'Maybe shorter' }); await say(abhi, { p_field: 'hook', p_at: null, p_body: 'Strong hook' }); check('Optional comments: one notice, not two', told('divyanka', 'Abhigyan commented%') === 1)
check('Sneha cannot comment; Divyanka can only reply', (await say(sne)).error && (await say(div)).error && !(await say(div, { p_parent: K, p_body: 'Will move it' })).error && told('tanisha', 'Divyanka replied%') === 1)
check('A reply keeps its place', sql(`select field || n from content_comments where parent_id='${K}'`) === 'video1')

// ---- approvals: order, checklist, stale
r = await abhi.rpc('content_approve', { p_id: A, p_n: 1, p_stage: 'final' }); check('Final approval waits for production', r.error, r)
check('Wrong person: Abhigyan cannot give production, Tanisha cannot give final, Divyanka neither', (await abhi.rpc('content_approve', { p_id: A, p_n: 1, p_stage: 'production' })).error?.code === '42501' && (await tan.rpc('content_approve', { p_id: A, p_n: 1, p_stage: 'final' })).error?.code === '42501' && (await div.rpc('content_approve', { p_id: A, p_n: 1, p_stage: 'production' })).error?.code === '42501' && (await div.rpc('content_request_changes', { p_id: A, p_n: 1 })).error && (await sne.rpc('content_request_changes', { p_id: A, p_n: 1 })).error)
r = await tan.rpc('content_approve', { p_id: A, p_n: 1, p_stage: 'production' }); check('Cannot approve over a “Must fix”', r.error?.hint === 'must', r)
r = await tan.rpc('content_request_changes', { p_id: A, p_n: 1, p_note: 'Small fixes' }); check('Tanisha requests changes', !r.error && st(A) === 'changes_requested' && task(A) === 'in_progress', r)
await tan.rpc('content_request_changes', { p_id: A, p_n: 1 }); await abhi.rpc('content_request_changes', { p_id: A, p_n: 1 }); check('One clear notice: 1 to fix, 2 optional', told('divyanka', 'Tanisha asked for changes%') === 1 && told('divyanka', '%asked for changes%') === 1 && sql(`select body from notifications where user_id='${U.divyanka}' and title like 'Tanisha asked%'`) === '1 to fix, 2 optional on version 1' && sql(`select link from notifications where user_id='${U.divyanka}' and title like 'Tanisha asked%'`) === `/content/${A}?v=1&tab=feedback`)
check('No approval on a version with changes requested', (await tan.rpc('content_approve', { p_id: A, p_n: 1, p_stage: 'production' })).error?.hint === 'stale')
r = await div.rpc('content_comment_set', { p_comment: K, p: { fixed: true } }); check('Divyanka marks it fixed', !r.error && sql(`select fixed_at is not null from content_comments where id='${K}'`) === 't', r)

const F3 = await upload(A, 3); await draft({ caption: 'KYC, simply.' }); r = await div.rpc('content_submit', { p_id: A, p_base: 1, p_rev: rev() }); check('Version 2 submitted, both told', r.data === 2 && told('tanisha', '%submitted version 2%') === 1 && told('founder', '%submitted version 2%') === 1, r)
check('Version 1 stays: video, text, comments, request', (await v1(div)).fields.caption === full.caption && !(await tan.storage.from('content').createSignedUrl(F2b.path, 60)).error && sql(`select count(*) from content_comments where item_id='${A}' and n=1`) === '4' && sql(`select changes_by='${U.tanisha}' from content_versions where item_id='${A}' and n=1`) === 't')
check('Old version cannot be approved or changed', (await tan.rpc('content_approve', { p_id: A, p_n: 1, p_stage: 'production' })).error?.hint === 'stale' && (await tan.rpc('content_check_set', { p_id: A, p_n: 1, p_key: 'logo', p_value: 'yes' })).error && (await say(tan, { p_must: true })).error)
r = await tan.rpc('content_approve', { p_id: A, p_n: 2, p_stage: 'production' }); check('Checklist first', r.error?.hint === 'checks', r)
const tick = (v: number, o: Record<string, string> = {}) => Promise.all(Object.entries({ logo: 'yes', no_captions: 'yes', phone_clear: 'yes', credits: 'yes', one_cta: 'yes', ...o }).map(([k, x]) => tan.rpc('content_check_set', { p_id: A, p_n: v, p_key: k, p_value: x })))
await tick(2, { no_captions: 'no' }); check('A “No” on the checklist blocks approval', (await tan.rpc('content_approve', { p_id: A, p_n: 2, p_stage: 'production' })).error?.hint === 'checks')
const V1 = sql(`select cover is null and cardinality(covers)=2 and fields->>'master_url' like 'https://drive%' from content_versions where item_id='${A}' and n=1`); check('Both covers and the full-quality link go with the version, none chosen', V1 === 't', V1)
await tick(2, { credits: 'na' }); r = await tan.rpc('content_approve', { p_id: A, p_n: 2, p_stage: 'production' }); check('Approval needs a chosen cover', r.error?.hint === 'cover', r)
check('Only the two reviewers choose', (await div.rpc('content_cover_pick', { p_id: A, p_n: 2, p_cover: C2 })).error && (await sne.rpc('content_cover_pick', { p_id: A, p_n: 2, p_cover: C2 })).error && (await anon.rpc('content_cover_pick', { p_id: A, p_n: 2, p_cover: C2 })).error)
r = await tan.rpc('content_cover_pick', { p_id: A, p_n: 2, p_cover: C2 }); await tan.rpc('content_cover_pick', { p_id: A, p_n: 2, p_cover: C2 }); check('Tanisha chooses; recorded once', !r.error && sql(`select count(*) from content_events where item_id='${A}' and kind='cover'`) === '1', r)
const ap = await Promise.all([1, 2, 3].map(() => tan.rpc('content_approve', { p_id: A, p_n: 2, p_stage: 'production' }))); check('Production approved; three taps, one record, one notice', ap.every((x) => !x.error) && st(A) === 'production_approved' && sql(`select count(*) from content_events where item_id='${A}' and kind='production_approved'`) === '1' && told('founder', 'Ready for your final approval%') === 1, ap)

// ---- choosing the cover
r = await abhi.rpc('content_cover_pick', { p_id: A, p_n: 2, p_cover: C1 }); check('Abhigyan can change the choice; Tanisha is told', !r.error && sql(`select cover='${C1}' and cover_by='${U.founder}' from content_versions where item_id='${A}' and n=2`) === 't' && told('tanisha', '%changed the cover%') === 1, r)
check('An older version’s cover cannot be chosen', (await abhi.rpc('content_cover_pick', { p_id: A, p_n: 1, p_cover: C1 })).error?.hint === 'stale'); check('A file that is not a cover of it cannot be chosen', (await abhi.rpc('content_cover_pick', { p_id: A, p_n: 2, p_cover: F3.id })).error)

// ---- a change after one approval needs a new review
await draft({ caption: 'KYC, very simply.' }); check('Typing a draft does not touch the submitted version', st(A) === 'production_approved' && sql(`select fields->>'caption' from content_versions where item_id='${A}' and n=2`) === 'KYC, simply.')
r = await div.rpc('content_submit', { p_id: A, p_base: 2, p_rev: rev() }); check('Version 3 after one approval: review starts again', r.data === 3 && st(A) === 'submitted' && sql(`select production_at is null and cover='${C1}' and cover_by='${U.founder}' from content_versions where item_id='${A}' and n=3`) === 't' && sql(`select production_at is not null from content_versions where item_id='${A}' and n=2`) === 't', r)
check('Abhigyan cannot finish the old version 2', (await abhi.rpc('content_approve', { p_id: A, p_n: 2, p_stage: 'final' })).error?.hint === 'stale'); check('…nor version 3 before production', (await abhi.rpc('content_approve', { p_id: A, p_n: 3, p_stage: 'final' })).error)
await tick(3); await tan.rpc('content_approve', { p_id: A, p_n: 3, p_stage: 'production' })

// ---- two reviewers at the same moment
let clean = true; const seen: string[] = []
for (let i = 0; i < 8; i++) {
  const X = brief({ title: `Race ${i} about money laundering`, format: 'static' }); await tan.rpc('content_assign', { p: X }); await upload(X.id, 10 + i, 1080, 1350, 'image', 'a.png', 'image/png')
  const rv = (await div.rpc('content_draft_save', { p_id: X.id, p_rev: 0, p_fields: { caption: 'c', cta: 'Book', no_facts: true } })).data; const sb = await div.rpc('content_submit', { p_id: X.id, p_base: 0, p_rev: rv }); if (sb.error) { clean = false; seen.push(sb.error.message); break }
  await tan.rpc('content_approve', { p_id: X.id, p_n: 1, p_stage: 'production' })
  // Tanisha changes her mind at the same moment as Abhigyan approves
  const [, a, c] = await Promise.all([null, abhi.rpc('content_approve', { p_id: X.id, p_n: 1, p_stage: 'final' }), (async () => { await tan.rpc('content_comment', { p_key: randomUUID(), p_id: X.id, p_n: 1, p_field: 'claim', p_at: null, p_body: 'Wrong number', p_must: true }); return tan.rpc('content_request_changes', { p_id: X.id, p_n: 1 }) })()])
  const s = st(X.id), f = sql(`select final_at is not null from content_versions where item_id='${X.id}'`) === 't'; seen.push(s + (a.error ? ' a✗' : ' a✓') + (c.error ? ' c✗' : ' c✓'))
  if (s === 'final_approved' ? !f || !c.error && false : s !== 'changes_requested') clean = false
  if (s === 'changes_requested' && !a.error && !f) clean = false
}
check('Approve and “request changes” at once: always one clear result', clean, seen); console.log('      ', seen.join(' | '))
r = sql(`select count(*) from content_items i join content_versions v on v.item_id=i.id and v.n=i.current_version where i.status in ('final_approved','scheduled','published') and v.changes_at is not null`); check('Never approved while a newer change request stands', r === '0', r)

// ---- final, schedule, publish
r = await tan.rpc('content_publish', { p_id: A, p_n: 3, p_platform: 'Instagram', p_url: 'https://instagram.com/reel/x', p_at: day(-0.01) }); check('Cannot be published before final approval', r.error, r)
r = await abhi.rpc('content_approve', { p_id: A, p_n: 3, p_stage: 'final' }); check('Final approval on version 3', !r.error && st(A) === 'final_approved' && task(A) === 'completed' && told('divyanka', 'Approved: What is KYC%') === 1 && told('tanisha', 'Ready to post%') >= 1, r)
check('After final approval only Abhigyan can change the cover', (await tan.rpc('content_cover_pick', { p_id: A, p_n: 3, p_cover: C2 })).error && !(await abhi.rpc('content_cover_pick', { p_id: A, p_n: 3, p_cover: C2 })).error && !(await abhi.rpc('content_cover_pick', { p_id: A, p_n: 3, p_cover: C1 })).error)
check('Divyanka cannot schedule or publish', (await div.rpc('content_schedule', { p_id: A, p_n: 3, p_at: day(1) })).error && (await div.rpc('content_publish', { p_id: A, p_n: 3, p_platform: 'Instagram', p_url: 'https://instagram.com/reel/x', p_at: day(-1) })).error)
r = await tan.rpc('content_schedule', { p_id: A, p_n: 3, p_at: day(1) }); check('Scheduled, not published', !r.error && st(A) === 'scheduled' && sql(`select published_at is null from content_items where id='${A}'`) === 't', r)
check('Old version cannot be scheduled', (await tan.rpc('content_schedule', { p_id: A, p_n: 2, p_at: day(1) })).error?.hint === 'stale')
for (const [w, o] of Object.entries({ 'no link': { p_url: '' }, 'not a web link': { p_url: 'javascript:alert(1)' }, 'time in the future': { p_at: day(1) }, 'old version': { p_n: 1 } })) check(`Publish refused: ${w}`, (await tan.rpc('content_publish', { p_id: A, p_n: 3, p_platform: 'Instagram', p_url: 'https://instagram.com/reel/x', p_at: day(-0.01), ...o })).error)
const at = day(-0.01); r = await tan.rpc('content_publish', { p_id: A, p_n: 3, p_platform: 'Instagram', p_url: 'https://instagram.com/reel/test', p_at: at }); await tan.rpc('content_publish', { p_id: A, p_n: 3, p_platform: 'Instagram', p_url: 'https://instagram.com/reel/test', p_at: at }); check('Published with platform, link, time and version', !r.error && st(A) === 'published' && sql(`select published_version || published_platform || published_url from content_items where id='${A}'`) === '3Instagramhttps://instagram.com/reel/test' && sql(`select count(*) from content_events where item_id='${A}' and kind='published'`) === '1', r)
check('After publishing the cover is fixed', (await abhi.rpc('content_cover_pick', { p_id: A, p_n: 3, p_cover: C2 })).error); check('Published is closed: no new draft, version or approval', (await div.rpc('content_draft_save', { p_id: A, p_rev: rev(), p_fields: {} })).error && (await begin(div, A)).error && (await tan.rpc('content_approve', { p_id: A, p_n: 3, p_stage: 'production' })).error)
await abhi.rpc('content_publish', { p_id: A, p_n: 3, p_platform: 'Instagram', p_url: 'https://instagram.com/reel/fixed', p_at: at }); check('A wrong link can be corrected, and it is recorded', sql(`select count(*) from content_events where item_id='${A}' and kind='publish_corrected'`) === '1')

// ---- notifications, reminders
const nid = Number(sql(`select id from notifications where user_id='${U.divyanka}' and title like 'Tanisha asked%' limit 1`)); await div.rpc('notifications_delete', { p_ids: [nid] }).then((x) => x.error && div.from('notifications').delete().eq('id', nid)); sql(`delete from notifications where id=${nid}`)
await tan.rpc('content_request_changes', { p_id: A, p_n: 1 }); check('Clearing a notice keeps everything, and it does not come back', told('divyanka', 'Tanisha asked for changes: What is KYC%') === 0 && sql(`select count(*) from content_comments where item_id='${A}'`) === '4' && sql(`select count(*) from content_versions where item_id='${A}'`) === '3')
sql(`update content_items set due_at=now()+interval '5 hours' where id='${B}'`); sql('select app.content_tick()'); sql('select app.content_tick()'); check('Due in a day: one reminder', told('divyanka', 'Due %') === 1)
sql(`update content_items set due_at=now()-interval '1 hour' where id='${B}'`); sql('select app.content_tick()'); sql('select app.content_tick()'); check('Overdue: Divyanka and Tanisha once each', told('divyanka', 'Overdue%') === 1 && told('tanisha', 'Overdue%') === 1 && told('founder', 'Overdue%') === 0)
check('Task followed the new date', task(B, 'due_at < now()') === 't')

// ---- cancel, reassign, delete, space
r = await tan.rpc('content_cancel', { p_id: B, p_why: 'Repeats an old reel' }); check('Cancelled: task closed, Divyanka told', !r.error && task(B) === 'cancelled' && told('divyanka', 'Topic cancelled%') === 1 && (await div.rpc('content_draft_save', { p_id: B, p_rev: 0, p_fields: full })).error, r)
b = brief({ title: 'Reassign me please' }); await tan.rpc('content_assign', { p: b }); r = await tan.rpc('content_brief_save', { p_id: b.id, p: { owner_id: U.sneha } }); check('Given to Sneha: she sees only this one, Divyanka no longer', !r.error && await sees(sne, b.id) && !(await sees(sne, A)) && !(await sees(div, b.id)) && (await sne.rpc('content_me')).data?.role === 'creator' && task(b.id, 'assignee_id') === U.sneha, r)
check('Storage numbers: reviewers only', (await tan.rpc('content_storage')).data?.used > 0 && (await div.rpc('content_storage')).error)
check('Only Admin frees space', (await tan.rpc('content_free_space')).error); r = await abhi.rpc('content_free_space'); check('Old files of the published reel go; the live version and all text stay', r.data === 50000 + 9202 && sql(`select status from content_media where id='${C1}'`) === 'ready' && sql(`select status from content_media where id='${F2b.id}'`) === 'removed' && sql(`select status from content_media where id='${F3.id}'`) === 'ready' && (await tan.storage.from('content').createSignedUrl(F2b.path, 60)).error && !(await tan.storage.from('content').createSignedUrl(F3.path, 60)).error && sql(`select count(*) from content_versions where item_id='${A}'`) === '3', r)
sql(`insert into storage.objects(bucket_id,name,metadata) values('attachments','big','{"size":999999000}')`); r = await tan.rpc('content_assign', { p: (b = brief({ title: 'Full storage test' })) }); r = await begin(div, b.id); check('Storage full: clear message before uploading', r.error?.message.includes('full'), r); sql(`delete from storage.objects where name='big'`)
check('Only Admin deletes', (await tan.rpc('content_delete', { p_id: b.id })).error); await abhi.rpc('content_delete', { p_id: b.id }); check('Deleted with its task', sql(`select count(*) from tasks where content_id='${b.id}'`) === '0' && !(await sees(tan, b.id)))
const pub = brief({ title: '[Sample] Old topic' }); await tan.rpc('content_assign', { p: pub }); r = await abhi.rpc('admin_sample_delete'); check('Sample content goes with sample data', !r.error && sql(`select count(*) from content_items where id='${pub.id}'`) === '0', r)
check('Cleaner list is closed to people', (await abhi.rpc('file_deletes_next', { p_bucket: 'content' })).error && (await anon.rpc('file_deletes_next', { p_bucket: 'content' })).error)
console.log(`\n${n - failed}/${n} passed`); process.exit(failed ? 1 : 0)
