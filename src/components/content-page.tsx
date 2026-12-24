'use client'

import { Check as CheckIcon, ChevronLeft, CircleAlert, CircleCheck, Clock, ExternalLink, History, MessageSquare, Pencil, Reply, Send, Trash2, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useRef, useState, useTransition } from 'react'
import { addContentComment, approveContent, cancelContent, deleteContent, pickCover, publishContent, requestChanges, scheduleContent, setCheck, setContentComment } from '@/lib/content-actions'
import { CHECKS, clock, designLabel, FORMATS, nextStep, PLATFORMS, PRIORITY, targetLabel, targetsFor, type CComment, type CEvent, type Check, type CRole, type Fields, type Item, type Media, type Version } from '@/lib/content'
import { isoToIst, istToIso, shortWhen } from '@/lib/leads'
import { Sheet, useToast } from './client'
import { AssignSheet, type Maker } from './content-assign'
import { CopyButton, Due, FormatIcon, Preview, StatusPill } from './content-bits'
import { Editor } from './content-editor'
import { Avatar, button, Field, inputClass, Pill } from './ui'

type Tab = 'brief' | 'submission' | 'feedback' | 'history'
type Me = { id: string; crole: CRole }
const first = (s?: string) => s?.split(' ')[0] ?? ''
const area = inputClass + ' h-auto py-2.5'

export function ContentPage({ item, me, names, roles, versions, media, urls, comments, checks, events, draft, makers, courses, others, visuals, v, tab: start }: { item: Item; me: Me; names: Record<string, string>; roles: { production: string; final: string }; versions: Version[]; media: Media[]; urls: Record<string, string>; comments: CComment[]; checks: Check[]; events: CEvent[]
  draft: { fields: Partial<Fields>; rev: number } | null; makers: Maker[]; courses: string[]; others: Pick<Item, 'id' | 'title' | 'hook' | 'status' | 'created_at'>[]; visuals: string[]; v: number | null; tab: Tab | null }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const player = useRef<HTMLVideoElement>(null); const stage = useRef<HTMLDivElement>(null)
  const owner = me.id === item.owner_id, boss = me.crole !== 'creator', closed = item.status === 'published' || item.status === 'cancelled', making = owner && ['assigned', 'in_progress', 'changes_requested'].includes(item.status)
  const [tab, setTab] = useState<Tab>(start ?? (making && item.status === 'assigned' && !item.current_version ? 'brief' : item.current_version || making ? 'submission' : 'brief'))
  const [n, setN] = useState(v ?? item.current_version); const [editing, setEditing] = useState(making && !v); const [sheet, setSheet] = useState<'' | 'edit' | 'cancel' | 'publish' | 'plan' | 'delete'>('')
  const ver = versions.find((x) => x.n === n) ?? null; const latest = Boolean(ver && ver.n === item.current_version)
  const step = nextStep(item, me, { owner: first(names[item.owner_id]) || 'Creator', ...roles })
  const byId = useMemo(() => Object.fromEntries(media.map((m) => [m.id, m])), [media])
  const here = comments.filter((c) => c.n === n); const must = here.filter((c) => c.must_fix && !c.parent_id), open = must.filter((c) => !c.fixed_at)
  const show = (t: Tab) => { setTab(t); const q = new URLSearchParams(); if (n && n !== item.current_version) q.set('v', String(n)); if (t !== 'submission') q.set('tab', t); history.replaceState(null, '', `/content/${item.id}${q.size ? '?' + q : ''}`) }
  const pick = (x: number) => { setN(x); setEditing(false) }
  const seek = (s: number) => { const p = player.current; if (!p) return; p.currentTime = s; void p.pause(); stage.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }
  const run = (fn: () => Promise<{ ok: boolean; message: string; field?: string } | null>, done?: () => void) => go(async () => { const r = await fn(); toast(r); if (r?.ok) done?.(); router.refresh() })
  const tabs: [Tab, string, number?][] = [['brief', 'Brief'], ['submission', editing ? 'My draft' : 'Submission'], ['feedback', 'Feedback', open.length || undefined], ['history', 'Version history', versions.length || undefined]]
  const copyAll = ver ? [ver.fields.caption, ver.fields.hashtags.map((t) => '#' + t).join(' ')].filter(Boolean).join('\n\n') : ''

  return (
    <div>
      <Link href="/content" className="-ml-2 mb-1 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text"><ChevronLeft size={18} /> Content Studio</Link>
      <header className="mb-4">
        <div className="flex flex-wrap items-start gap-2"><span className="mt-0.5 text-blue-text"><FormatIcon f={item.format} size={24} /></span><h1 className="mr-auto min-w-0 flex-1 break-words text-[22px] font-bold leading-tight tracking-tight sm:text-2xl">{item.title}</h1><StatusPill s={item.status} /></div>
        <p className="mt-1 text-sm text-muted">{FORMATS[item.format]}, {item.platform} · {names[item.owner_id] ?? 'Creator'} · <Due i={item} />{item.publish_at && !closed && ` · posting ${shortWhen(item.publish_at)}`}</p>
        {step.who && <p className={`mt-3 flex items-center gap-2 rounded-lg p-3 text-sm ${step.mine ? 'bg-tint font-semibold text-blue-text' : 'bg-line/50'}`}><Clock size={16} className="shrink-0" /> <span><b>Next:</b> {step.who} {step.text}.</span></p>}
        {item.status === 'published' && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-ok-bg p-3 text-sm text-ok"><CircleCheck size={18} /><span className="mr-auto min-w-0">Version {item.published_version} went live on {item.published_platform}, {item.published_at && shortWhen(item.published_at)}.</span><a href={item.published_url!} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 font-semibold underline"><ExternalLink size={14} /> Open live post</a>{boss && <button onClick={() => setSheet('publish')} className="min-h-9 font-semibold underline">Correct it</button>}</div>}
      </header>
      <div role="tablist" className="scrollbar-none mb-4 flex gap-1 overflow-x-auto rounded-xl bg-line/50 p-1">{tabs.map(([k, l, c]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => show(k)} className={`h-10 min-w-fit flex-1 rounded-lg px-3 text-sm font-semibold ${tab === k ? 'bg-surface shadow-card' : 'text-muted'}`}>{l}{c ? ` ${c}` : ''}</button>)}</div>

      {tab === 'brief' && <Brief item={item} names={names} boss={boss} closed={closed} onEdit={() => setSheet('edit')} onCancel={() => setSheet('cancel')} onDelete={me.crole === 'final' ? () => setSheet('delete') : undefined} onStart={making ? () => { setEditing(true); show('submission') } : undefined} started={item.status !== 'assigned'} />}
      {tab === 'history' && <HistoryTab versions={versions} events={events} comments={comments} names={names} current={item.current_version} published={item.published_version} onOpen={(x) => { pick(x); setTab('submission'); history.replaceState(null, '', `/content/${item.id}?v=${x}`) }} />}
      {/* Stays mounted while other tabs are open, so typing and uploads are never lost. */}
      {owner && !closed && <div hidden={!(tab === 'submission' && editing)}>{(editing || making) && <Editor item={item} media={media.filter((m) => m.in_draft && m.status === 'ready')} urls={urls} draft={draft} visuals={visuals} onBack={item.current_version > 0 ? () => { setEditing(false); setN(item.current_version) } : undefined} />}</div>}

      {((tab === 'submission' && !editing) || tab === 'feedback') && (!ver ? <p className="card p-5 text-sm text-muted">{owner ? 'Nothing submitted yet. Work on it under My draft.' : `${first(names[item.owner_id]) || 'The creator'} has not submitted anything yet. You get a notification when it is ready.`}</p> : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(17rem,22rem)_1fr]">
          <div ref={stage} className="space-y-3 scroll-mt-20 lg:sticky lg:top-20">
            {versions.length > 1 && <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Version">{versions.map((x) => <button key={x.n} onClick={() => pick(x.n)} aria-pressed={x.n === n} className={`h-10 rounded-full px-3.5 text-sm font-semibold ${x.n === n ? 'bg-blue text-on-blue' : 'border border-line bg-surface'}`}>V{x.n}{x.n === item.current_version && ' latest'}</button>)}</div>}
            <Preview media={ver.media.map((i) => byId[i]).filter(Boolean)} cover={byId[ver.cover ?? ver.covers[0] ?? '']} urls={urls} format={item.format} player={player} />
          </div>
          <div className="min-w-0 space-y-4">
            {!latest && <p className="flex flex-wrap items-center gap-2 rounded-lg bg-warn-bg p-3 text-sm font-medium text-warn"><History size={16} /> <span className="mr-auto">You are looking at the older version {n}. It cannot be approved.</span><button onClick={() => pick(item.current_version)} className="min-h-9 font-semibold underline">Open version {item.current_version}</button></p>}
            <Approvals ver={ver} names={names} published={item.published_version === ver.n} />
            {ver.changes_at && <p className="rounded-lg bg-warn-bg p-3 text-sm text-warn"><b>{first(names[ver.changes_by ?? '']) || 'A reviewer'} asked for changes</b> on version {ver.n}, {shortWhen(ver.changes_at)}.{ver.changes_note && ` “${ver.changes_note}”`}</p>}
            {owner && !closed && latest && <div className="flex flex-wrap gap-2">{!making ? <button onClick={() => { setEditing(true); setTab('submission') }} className={button('secondary', 'sm')}><Pencil size={16} /> Make a new version</button> : <button onClick={() => { setEditing(true); setTab('submission') }} className={button('primary', 'sm')}><Pencil size={16} /> {item.status === 'changes_requested' ? 'Fix it: open my draft' : 'Open my draft'}</button>}{!making && <p className="w-full text-xs text-muted">A new version has to be reviewed again.</p>}</div>}
            {ver.covers.length > 1 && <Covers ver={ver} byId={byId} urls={urls} names={names} busy={busy} onPick={boss && latest && !owner && (['submitted', 'production_approved'].includes(item.status) || (me.crole === 'final' && ['final_approved', 'scheduled'].includes(item.status))) ? (id) => run(() => pickCover(item.id, ver.n, id)) : undefined} />}
            {boss && latest && !owner && ['submitted', 'production_approved'].includes(item.status) && <ReviewPanel key={ver.n} item={item} n={ver.n} me={me} roles={roles} checks={checks.filter((c) => c.n === ver.n)} must={must.length} noCover={ver.covers.length > 1 && !ver.cover} busy={busy} run={run} onFeedback={() => show('feedback')} />}
            {boss && latest && ['final_approved', 'scheduled'].includes(item.status) && <section className="card space-y-3 p-4"><h2 className="font-semibold">Version {ver.n} is approved. Post it by hand.</h2><p className="text-sm text-muted">Download the video{ver.covers.length > 1 ? ' and the chosen cover' : ''}, copy the text, post it, then record the live link.</p><div className="flex flex-wrap gap-2"><CopyButton text={copyAll} label="Copy caption and hashtags" /><button onClick={() => setSheet('plan')} className={button('secondary', 'sm')}><Clock size={16} /> {item.status === 'scheduled' ? 'Change posting time' : 'Plan posting time'}</button><button onClick={() => setSheet('publish')} className={button('primary', 'sm')}><Send size={16} /> Mark published</button></div></section>}
            {tab === 'feedback' ? <Feedback key={n} item={item} n={n} latest={latest} me={me} owner={owner} boss={boss} closed={closed} comments={here} player={player} seek={seek} busy={busy} run={run} toast={toast} /> : <Package f={ver.fields} item={item} copyAll={copyAll} counts={here.reduce<Record<string, number>>((g, c) => { if (!c.parent_id) g[c.field] = (g[c.field] ?? 0) + 1; return g }, {})} onComments={() => show('feedback')} />}
          </div>
        </div>))}

      {sheet === 'edit' && <AssignSheet makers={makers} courses={courses} items={others} item={item} onClose={() => setSheet('')} />}
      {sheet === 'cancel' && <Ask title="Cancel this topic?" text={`${first(names[item.owner_id])} is told, and the task is closed. Everything already made is kept.`} label="Reason (optional)" action="Cancel topic" busy={busy} onClose={() => setSheet('')} onGo={(x) => run(() => cancelContent(item.id, x), () => setSheet(''))} />}
      {sheet === 'delete' && <Ask title="Delete for good?" text="The brief, files, versions, comments and approvals are deleted and cannot be restored. Type DELETE to confirm." label="Type DELETE" action="Delete for good" need="DELETE" busy={busy} onClose={() => setSheet('')} onGo={() => run(() => deleteContent(item.id), () => router.replace('/content'))} />}
      {sheet === 'plan' && <Plan item={item} busy={busy} onClose={() => setSheet('')} onGo={(at) => run(() => scheduleContent(item.id, item.current_version, at), () => setSheet(''))} />}
      {sheet === 'publish' && <Publish item={item} onClose={() => setSheet('')} />}
    </div>
  )
}

const Line = ({ l, children }: { l: string; children: React.ReactNode }) => <div><dt className="text-sm text-muted">{l}</dt><dd className="mt-0.5 whitespace-pre-line break-words font-medium">{children}</dd></div>
function Brief({ item, names, boss, closed, onEdit, onCancel, onDelete, onStart, started }: { item: Item; names: Record<string, string>; boss: boolean; closed: boolean; onEdit: () => void; onCancel: () => void; onDelete?: () => void; onStart?: () => void; started: boolean }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[2fr_1fr]">
      <dl className="card space-y-4 p-5"><Line l="Topic">{item.title}</Line>{item.takeaway && <Line l="Main takeaway">{item.takeaway}</Line>}{item.audience && <Line l="Audience">{item.audience}</Line>}{item.angle && <Line l="Suggested angle">{item.angle}</Line>}{item.cta && <Line l="CTA">{item.cta}</Line>}
        {item.links.length > 0 && <div><dt className="text-sm text-muted">Reference links</dt><dd>{item.links.map((l) => <a key={l} href={l} target="_blank" rel="noreferrer" className="flex min-h-9 items-center gap-1.5 break-all font-medium text-blue-text underline"><ExternalLink size={14} className="shrink-0" /> {l}</a>)}</dd></div>}</dl>
      <div className="space-y-4"><dl className="card grid grid-cols-2 gap-4 p-5"><Line l="Type">{FORMATS[item.format]}</Line><Line l="Platform">{item.platform}</Line><Line l="Deadline">{shortWhen(item.due_at)}</Line><Line l="Priority">{PRIORITY[item.priority]}</Line><Line l="Planned posting">{item.publish_at ? shortWhen(item.publish_at) : 'Not set'}</Line><Line l="Assigned to">{names[item.owner_id] ?? 'Creator'}</Line><Line l="Given by">{names[item.assigner_id ?? ''] ?? 'Team'}</Line>{item.course && <Line l="Course">{item.course}</Line>}{item.campaign && <Line l="Campaign">{item.campaign}</Line>}</dl>
        {onStart && <button onClick={onStart} className={button() + ' w-full'}>{started ? 'Open my draft' : 'Start working on it'}</button>}
        {boss && <div className="flex flex-wrap gap-2">{!closed && <><button onClick={onEdit} className={button('secondary', 'sm')}><Pencil size={16} /> Edit brief or deadline</button><button onClick={onCancel} className={button('ghost', 'sm') + ' text-bad'}><X size={16} /> Cancel topic</button></>}{onDelete && <button onClick={onDelete} className={button('ghost', 'sm') + ' text-bad'}><Trash2 size={16} /> Delete</button>}</div>}</div>
    </div>)
}

function Approvals({ ver, names, published }: { ver: Version; names: Record<string, string>; published: boolean }) {
  const one = (l: string, by: string | null, at: string | null) => <div className="flex min-w-0 flex-1 basis-44 items-center gap-2 rounded-xl border border-line p-3">{at ? <CircleCheck size={20} className="shrink-0 text-ok" /> : <Clock size={20} className="shrink-0 text-muted" />}<div className="min-w-0"><p className="text-sm font-semibold">{l}</p><p className="text-xs text-muted">{at ? `${first(names[by ?? '']) || 'Reviewer'}, ${shortWhen(at)}` : ver.changes_at ? 'Not given' : 'Waiting'}</p></div></div>
  return <div><p className="mb-2 flex flex-wrap items-center gap-2 text-sm"><b>Version {ver.n}</b><span className="text-muted">submitted {shortWhen(ver.submitted_at)} by {first(names[ver.submitted_by ?? '']) || 'the creator'}</span>{published && <Pill tone="green">Published version</Pill>}</p><div className="flex flex-wrap gap-2">{one('Production approval', ver.production_by, ver.production_at)}{one('Final approval', ver.final_by, ver.final_at)}</div></div>
}

/** The two covers of a reel, side by side. Both reviewers see the same choice and who made it. */
function Covers({ ver, byId, urls, names, busy, onPick }: { ver: Version; byId: Record<string, Media>; urls: Record<string, string>; names: Record<string, string>; busy: boolean; onPick?: (id: string) => void }) {
  return (
    <section className={`card p-4 ${onPick && !ver.cover ? '!border-blue' : ''}`}><h2 className="font-semibold">{ver.cover ? `Cover ${ver.covers.indexOf(ver.cover) + 1} is chosen` : onPick ? 'Choose the cover to post' : 'Cover not chosen yet'}</h2>
      {ver.cover && ver.cover_at && <p className="text-sm text-muted">{first(names[ver.cover_by ?? '']) || 'A reviewer'}, {shortWhen(ver.cover_at)}</p>}
      <div className="mt-3 grid max-w-md grid-cols-2 gap-3">{ver.covers.map((id, x) => { const m = byId[id], on = ver.cover === id, url = m?.status === 'ready' ? urls[id] : undefined; return (
        <div key={id} className="min-w-0"><div className={`relative flex aspect-[9/16] items-center justify-center overflow-hidden rounded-xl bg-line/50 ${on ? 'outline-3 outline-offset-2 outline-[#1F9D55]' : ''}`}>{url ? <a href={url} target="_blank" rel="noreferrer" aria-label={`Open cover ${x + 1} in full size`} className="size-full"><img src={url} alt={`Cover ${x + 1}`} className="size-full object-contain" /></a> : <span className="p-3 text-center text-sm text-muted">Removed to save space</span>}
          {on && <span className="absolute left-2 top-2"><Pill tone="green"><CheckIcon size={12} /> Chosen</Pill></span>}</div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-1"><b className="text-sm">Cover {x + 1}</b>{url && <a href={`${url}&download=${encodeURIComponent(m.name)}`} className="inline-flex min-h-9 items-center text-xs font-semibold text-blue-text">Download</a>}</div>
          {onPick && !on && <button disabled={busy} onClick={() => onPick(id)} className={button(ver.cover ? 'secondary' : 'primary', 'sm') + ' mt-1 w-full'}>Choose cover {x + 1}</button>}</div>) })}</div>
    </section>)
}

function Package({ f, item, copyAll, counts, onComments }: { f: Fields; item: Item; copyAll: string; counts: Record<string, number>; onComments: () => void }) {
  const row = (k: string, l: string, x: React.ReactNode) => x ? <div className="py-3 first:pt-0 last:pb-0"><div className="flex items-center justify-between gap-2"><h3 className="text-sm text-muted">{l}</h3>{counts[k] > 0 && <button onClick={onComments} className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-blue-text"><MessageSquare size={14} /> {counts[k]} comment{counts[k] > 1 ? 's' : ''}</button>}</div><div className="mt-0.5 whitespace-pre-line break-words">{x}</div></div> : null
  return (
    <>
      {(f.hook || f.script || f.ending || f.design || f.visual) && <section className="card p-4"><h2 className="mb-3 font-semibold">{item.format === 'reel' ? 'Script' : 'Text on the design'}</h2><div className="divide-y divide-line">{row('hook', 'Hook', f.hook)}{row('script', 'Script or voiceover', f.script)}{row('ending', 'Ending', f.ending)}{row('design', designLabel(item.format), f.design)}{row('visual', 'Visual idea', f.visual)}</div></section>}
      <section className="card p-4"><div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="mr-auto font-semibold">Post</h2><CopyButton text={copyAll} label="Copy caption and hashtags" /></div><div className="divide-y divide-line">{row('caption', 'Post caption (under the post)', f.caption)}{row('hashtags', 'Hashtags', f.hashtags.map((t) => '#' + t).join(' '))}{row('cta', 'CTA', f.cta && <>{f.cta}{f.cta_url && <a href={f.cta_url} target="_blank" rel="noreferrer" className="block break-all text-sm font-medium text-blue-text underline">{f.cta_url}</a>}</>)}</div></section>
      <section className="card p-4"><h2 className="mb-2 font-semibold">Sources</h2>{f.sources.length ? <ul className="divide-y divide-line">{f.sources.map((s, x) => <li key={x} className="py-3 first:pt-0 last:pb-0"><p className="font-medium">{s.claim}</p><p className="break-words text-sm text-muted">{s.reference}</p><p className="mt-1 text-sm">On screen: <b>{s.credit}</b></p></li>)}</ul> : <p className="text-sm text-muted">No facts or figures used.</p>}</section>
      {f.master_url && <section className="card p-4"><h2 className="font-semibold">Full-quality video</h2><p className="text-sm text-muted">Post this file, not the smaller copy shown here.</p><a href={f.master_url} target="_blank" rel="noreferrer" className="mt-1 flex min-h-9 items-center gap-1.5 break-all font-medium text-blue-text underline"><ExternalLink size={14} className="shrink-0" /> Open the full-quality file</a></section>}
      {(f.note || f.project_url) && <section className="card p-4"><h2 className="mb-2 font-semibold">From the creator</h2>{f.note && <p className="whitespace-pre-line break-words">{f.note}</p>}{f.project_url && <a href={f.project_url} target="_blank" rel="noreferrer" className="mt-1 flex min-h-9 items-center gap-1.5 break-all font-medium text-blue-text underline"><ExternalLink size={14} className="shrink-0" /> Editable project</a>}</section>}
    </>)
}

type Run = (fn: () => Promise<{ ok: boolean; message: string; field?: string } | null>, done?: () => void) => void
function ReviewPanel({ item, n, me, roles, checks, must, noCover, busy, run, onFeedback }: { item: Item; n: number; me: Me; roles: { production: string; final: string }; checks: Check[]; must: number; noCover: boolean; busy: boolean; run: Run; onFeedback: () => void }) {
  const [note, setNote] = useState(''); const [asking, setAsking] = useState(false); const [local, setLocal] = useState<Record<string, string>>(Object.fromEntries(checks.map((c) => [c.key, c.value]))); const toast = useToast(); const router = useRouter()
  const mine = me.crole === 'production' ? item.status === 'submitted' : item.status === 'production_approved'; const reel = item.format === 'reel'; const done = CHECKS.filter(([k]) => local[k]).length, no = Object.values(local).includes('no')
  const set = async (k: string, val: string) => { const was = local[k]; setLocal((x) => ({ ...x, [k]: val })); const r = await setCheck(item.id, n, k, val); if (!r?.ok) { toast(r); setLocal((x) => ({ ...x, [k]: was })); router.refresh() } }
  return (
    <section className={`card space-y-4 p-4 ${mine ? '!border-blue' : ''}`}>
      <h2 className="font-semibold">{mine ? 'Your review' : me.crole === 'final' ? `${roles.production} checks production first. You can comment or request changes now.` : `Production approved. ${roles.final} gives final approval.`}</h2>
      {reel && <fieldset><legend className="mb-2 text-sm font-medium">Reel checklist <span className="font-normal text-muted">{done} of {CHECKS.length}</span></legend><ul className="divide-y divide-line rounded-xl border border-line">{CHECKS.map(([k, l]) => <li key={k} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2"><span className="min-w-0 flex-1 basis-48 text-sm">{l}</span><span role="radiogroup" aria-label={l} className="flex gap-1">{([['yes', 'Yes'], ['no', 'No'], ...(k === 'credits' ? [['na', 'None used']] : [])] as [string, string][]).map(([val, t]) => <button key={val} role="radio" aria-checked={local[k] === val} onClick={() => void set(k, val)} className={`h-10 min-w-12 rounded-lg border px-2.5 text-sm font-semibold ${local[k] === val ? (val === 'no' ? 'border-bad bg-bad-bg text-bad' : 'border-ok bg-ok-bg text-ok') : 'border-line'}`}>{t}</button>)}</span></li>)}</ul></fieldset>}
      {asking ? <div className="space-y-3 rounded-xl bg-warn-bg p-3"><p className="text-sm text-warn">{must ? <><b>{must} “Must fix” comment{must > 1 ? 's' : ''}</b> will be sent in one notification.</> : <><b>Add a “Must fix” comment first</b>, so it is clear what to change.</>}</p>
        {must ? <><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Short message (optional)" aria-label="Short message" className={area} /><div className="flex gap-2"><button disabled={busy} onClick={() => run(() => requestChanges(item.id, n, note), () => setAsking(false))} className={button('primary', 'sm')}>Send request</button><button onClick={() => setAsking(false)} className={button('ghost', 'sm')}>Not now</button></div></> : <div className="flex gap-2"><button onClick={() => { setAsking(false); onFeedback() }} className={button('primary', 'sm')}>Add a comment</button><button onClick={() => setAsking(false)} className={button('ghost', 'sm')}>Not now</button></div>}</div>
        : <div className="flex flex-wrap gap-2"><button onClick={onFeedback} className={button('secondary', 'sm')}><MessageSquare size={16} /> Comment</button><button disabled={busy} onClick={() => setAsking(true)} className={button('secondary', 'sm')}><CircleAlert size={16} /> Request changes</button>
          {mine && <button disabled={busy || (me.crole === 'production' && reel && (done < CHECKS.length || no)) || must > 0 || noCover} onClick={() => run(() => approveContent(item.id, n, me.crole === 'final' ? 'final' : 'production'))} className={button('primary', 'sm') + ' !bg-[#1F9D55] !text-white'}><CheckIcon size={16} /> {me.crole === 'final' ? 'Give final approval' : 'Approve production'}</button>}</div>}
      {mine && !asking && (must > 0 ? <p className="text-sm text-muted">This version has a “Must fix” comment, so it cannot be approved. Request changes, or mark your comment optional.</p> : noCover ? <p className="text-sm text-muted">Choose one of the two covers to approve.</p> : me.crole === 'production' && reel && (no ? <p className="text-sm text-muted">A “No” on the checklist needs a change request.</p> : done < CHECKS.length && <p className="text-sm text-muted">Finish the checklist to approve.</p>))}
    </section>)
}

function Feedback({ item, n, latest, me, owner, boss, closed, comments, player, seek, busy, run, toast }: { item: Item; n: number; latest: boolean; me: Me; owner: boolean; boss: boolean; closed: boolean; comments: CComment[]; player: React.RefObject<HTMLVideoElement | null>; seek: (s: number) => void; busy: boolean; run: Run; toast: (r: { ok: boolean; message: string }) => void }) {
  const targets = targetsFor(item.format); const hasVideo = item.format === 'reel' || item.format === 'story'
  const [field, setField] = useState(hasVideo ? 'video' : 'general'); const [at, setAt] = useState(''); const [body, setBody] = useState(''); const [must, setMust] = useState(false); const [key, setKey] = useState(() => crypto.randomUUID())
  const canMust = latest && ['submitted', 'production_approved'].includes(item.status)
  const secs = (() => { const m = at.trim().match(/^(?:(\d{1,3}):)?(\d{1,2})$/); return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null })()
  const post = () => { if (field === 'video' && at.trim() && secs === null) { toast({ ok: false, message: 'Write the time like 0:12.' }); return } run(() => addContentComment({ key, id: item.id, n, field, at: field === 'video' ? secs : null, body, must: must && canMust }), () => { setBody(''); setAt(''); setMust(false); setKey(crypto.randomUUID()) }) }
  const top = comments.filter((c) => !c.parent_id).sort((a, b) => Number(b.must_fix) - Number(a.must_fix) || Number(Boolean(a.fixed_at)) - Number(Boolean(b.fixed_at)) || a.created_at.localeCompare(b.created_at))
  const groups: [string, CComment[]][] = [['Must fix', top.filter((c) => c.must_fix)], ['Optional', top.filter((c) => !c.must_fix)]]
  return (
    <>
      {boss && !owner && !closed && <section className="card space-y-3 p-4"><h2 className="font-semibold">Add a comment on version {n}</h2>
        <div className="grid grid-cols-2 gap-3"><Field label="About"><select value={field} onChange={(e) => setField(e.target.value)} className={inputClass}>{targets.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {field === 'video' && <div><Field label="Time in the video"><input value={at} onChange={(e) => setAt(e.target.value)} placeholder="0:12" inputMode="numeric" className={inputClass} /></Field><button type="button" onClick={() => setAt(clock(player.current?.currentTime ?? 0))} className="mt-1 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-blue-text"><Clock size={14} /> Use the current time</button></div>}</div>
        <textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} placeholder="What should change, or what is good?" aria-label="Comment" className={area} />
        <div className="flex flex-wrap items-center gap-3">{canMust && <label className="mr-auto flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={must} onChange={(e) => setMust(e.target.checked)} className="size-5" /> Must fix before approval</label>}<button disabled={busy || !body.trim()} onClick={post} className={button('primary', 'sm') + ' ml-auto'}><Send size={16} /> Add comment</button></div></section>}
      {!top.length ? <p className="card p-4 text-sm text-muted">No comments on version {n}.</p> : groups.filter(([, l]) => l.length).map(([t, l]) => <section key={t}><h2 className={`mb-2 flex items-center gap-2 font-semibold ${t === 'Must fix' ? 'text-bad' : ''}`}>{t === 'Must fix' && <CircleAlert size={18} />}{t} <span className="text-sm font-normal text-muted">{l.length}</span></h2>
        <ul className="space-y-2">{l.map((c) => <Comment key={c.id} c={c} replies={comments.filter((r) => r.parent_id === c.id)} me={me} canReply={!closed && (owner || boss)} canFix={!closed && owner && c.must_fix} canSwitch={canMust && c.author_id === me.id} item={item} n={n} seek={seek} busy={busy} run={run} />)}</ul></section>)}
    </>)
}
function Comment({ c, replies, canReply, canFix, canSwitch, item, n, seek, busy, run }: { c: CComment; replies: CComment[]; me: Me; canReply: boolean; canFix: boolean; canSwitch: boolean; item: Item; n: number; seek: (s: number) => void; busy: boolean; run: Run }) {
  const [open, setOpen] = useState(false); const [text, setText] = useState(''); const [key, setKey] = useState(() => crypto.randomUUID())
  return (
    <li className={`card p-3.5 ${c.must_fix && !c.fixed_at ? 'border-l-4 border-l-bad' : ''}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm"><Avatar name={c.author_name} size={28} /><b>{first(c.author_name)}</b><span className="text-xs text-muted">{shortWhen(c.created_at)}</span>
        {c.at_seconds != null ? <button onClick={() => seek(Number(c.at_seconds))} title="Go to this moment" className="inline-flex min-h-9 items-center gap-1 rounded-full bg-tint px-3 text-sm font-semibold text-blue-text"><Clock size={14} /> {clock(Number(c.at_seconds))}</button> : <Pill tone="blue">{targetLabel(c.field)}</Pill>}
        {c.fixed_at && <Pill tone="green"><CheckIcon size={12} /> Fixed</Pill>}</div>
      <p className="mt-2 whitespace-pre-line break-words">{c.body}</p>
      {replies.length > 0 && <ul className="mt-2 space-y-2 border-l-2 border-line pl-3">{replies.map((r) => <li key={r.id} className="text-sm"><b>{first(r.author_name)}</b> <span className="text-xs text-muted">{shortWhen(r.created_at)}</span><p className="whitespace-pre-line break-words">{r.body}</p></li>)}</ul>}
      <div className="mt-2 flex flex-wrap gap-1">{canFix && <button disabled={busy} onClick={() => run(() => setContentComment(c.id, { fixed: !c.fixed_at }, item.id))} className={button(c.fixed_at ? 'ghost' : 'secondary', 'sm')}><CheckIcon size={16} /> {c.fixed_at ? 'Not fixed yet' : 'Mark fixed'}</button>}
        {canReply && !open && <button onClick={() => setOpen(true)} className={button('ghost', 'sm')}><Reply size={16} /> Reply</button>}{canSwitch && <button disabled={busy} onClick={() => run(() => setContentComment(c.id, { must_fix: !c.must_fix }, item.id))} className={button('ghost', 'sm')}>{c.must_fix ? 'Make optional' : 'Make must fix'}</button>}</div>
      {open && <div className="mt-2 flex gap-2"><input data-focus autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="Reply" placeholder="Reply" className={inputClass + ' h-11'} /><button disabled={busy || !text.trim()} onClick={() => run(() => addContentComment({ key, id: item.id, n, field: c.field, at: null, body: text, must: false, parent: c.id }), () => { setText(''); setOpen(false); setKey(crypto.randomUUID()) })} className={button('primary', 'sm')}>Send</button></div>}
    </li>)
}

const EVENT: Record<string, string> = { assigned: 'assigned the topic', deadline: 'changed the deadline', reassigned: 'gave it to someone else', brief: 'changed the brief', submitted: 'submitted', changes_requested: 'requested changes', production_approved: 'approved production', final_approved: 'gave final approval', scheduled: 'planned the posting', published: 'marked it published', publish_corrected: 'corrected the live details', cancelled: 'cancelled the topic', cover: 'chose the cover' }
function HistoryTab({ versions, events, comments, names, current, published, onOpen }: { versions: Version[]; events: CEvent[]; comments: CComment[]; names: Record<string, string>; current: number; published: number | null; onOpen: (n: number) => void }) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <section><h2 className="mb-2 font-semibold">Versions</h2>{!versions.length ? <p className="card p-4 text-sm text-muted">Nothing submitted yet.</p> : <ul className="space-y-2">{[...versions].reverse().map((v) => { const c = comments.filter((x) => x.n === v.n && !x.parent_id); return (
        <li key={v.n} className={`card p-4 ${v.n === current ? '!border-blue' : ''}`}><div className="flex flex-wrap items-center gap-2"><b className="text-lg">Version {v.n}</b>{v.n === current && <Pill tone="blue">Latest</Pill>}{v.n === published && <Pill tone="green">Published</Pill>}<span className="ml-auto text-sm text-muted">{shortWhen(v.submitted_at)}</span></div>
          <ul className="mt-2 space-y-1 text-sm">{v.changes_at && <li className="text-warn">Changes requested by {first(names[v.changes_by ?? '']) || 'a reviewer'}, {shortWhen(v.changes_at)}</li>}{v.production_at && <li className="text-ok">Production approved by {first(names[v.production_by ?? '']) || 'a reviewer'}, {shortWhen(v.production_at)}</li>}{v.final_at && <li className="text-ok">Final approved by {first(names[v.final_by ?? '']) || 'a reviewer'}, {shortWhen(v.final_at)}</li>}{!v.changes_at && !v.production_at && <li className="text-muted">{v.n === current ? 'Waiting for review' : 'Replaced before it was reviewed'}</li>}<li className="text-muted">{c.length} comment{c.length === 1 ? '' : 's'}{c.some((x) => x.must_fix) && `, ${c.filter((x) => x.must_fix).length} must fix`}</li></ul>
          <button onClick={() => onOpen(v.n)} className={button('secondary', 'sm') + ' mt-3'}>Open version {v.n}</button></li>) })}</ul>}</section>
      <section><h2 className="mb-2 font-semibold">What happened</h2><ol className="card divide-y divide-line">{[...events].reverse().map((e) => <li key={e.id} className="px-4 py-3 text-sm"><b>{first(e.actor_name)}</b> {EVENT[e.kind] ?? e.kind}{e.n && ` (version ${e.n})`}{e.detail && <span className="block break-words text-muted">{e.detail}</span>}<span className="block text-xs text-muted">{shortWhen(e.created_at)}</span></li>)}</ol></section>
    </div>)
}

function Ask({ title, text, label, action, need, busy, onClose, onGo }: { title: string; text: string; label: string; action: string; need?: string; busy: boolean; onClose: () => void; onGo: (x: string) => void }) {
  const [x, setX] = useState('')
  return <Sheet title={title} onClose={onClose}><p className="mb-4 text-sm">{text}</p><Field label={label}><input data-focus value={x} onChange={(e) => setX(e.target.value)} maxLength={300} className={inputClass} /></Field><div className="mt-5 grid grid-cols-2 gap-2"><button onClick={onClose} className={button('secondary')}>Go back</button><button disabled={busy || (need ? x !== need : false)} onClick={() => onGo(x)} className={button('danger')}>{action}</button></div></Sheet>
}
function Plan({ item, busy, onClose, onGo }: { item: Item; busy: boolean; onClose: () => void; onGo: (at: string | null) => void }) {
  const [at, setAt] = useState(item.publish_at ? isoToIst(item.publish_at) : '')
  return <Sheet title="Plan posting time" onClose={onClose}><p className="mb-4 text-sm">This adds it to the calendar and reminds you at that time. Nothing is posted by itself.</p><Field label="Date and time (IST)"><input data-focus type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} /></Field><button disabled={busy || !at} onClick={() => onGo(istToIso(at))} className={button() + ' mt-5 w-full'}>Save posting time</button>{item.status === 'scheduled' && <button disabled={busy} onClick={() => onGo(null)} className={button('ghost', 'sm') + ' mt-2 w-full'}>Remove posting time</button>}</Sheet>
}
function Publish({ item, onClose }: { item: Item; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [bad, setBad] = useState<{ field?: string; message: string } | null>(null)
  const [p, setP] = useState(item.published_platform ?? item.platform); const [u, setU] = useState(item.published_url ?? ''); const [at, setAt] = useState(isoToIst(item.published_at ?? new Date().toISOString()))
  const er = (k: string) => (bad?.field === k ? bad.message : undefined)
  return <Sheet title={item.status === 'published' ? 'Correct the live details' : 'Mark published'} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); go(async () => { const r = await publishContent(item.id, item.status === 'published' ? item.published_version! : item.current_version, p, u.trim(), istToIso(at)); if (r?.ok) { toast(r); onClose(); router.refresh() } else setBad({ field: r?.field, message: r?.message ?? 'Could not save.' }) }) }}>
    <p className="text-sm">Do this after the post is live. It is recorded against version {item.published_version ?? item.current_version}.</p>
    <Field label="Platform" error={er('platform')}><select value={p} onChange={(e) => setP(e.target.value)} className={inputClass}>{PLATFORMS.map((x) => <option key={x}>{x}</option>)}</select></Field>
    <Field label="Live link" error={er('url')}><input data-focus value={u} onChange={(e) => setU(e.target.value)} inputMode="url" placeholder="https://www.instagram.com/reel/…" className={inputClass} /></Field>
    <Field label="Posted at (IST)" error={er('at')}><input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} /></Field>
    {bad && !['platform', 'url', 'at'].includes(bad.field ?? '') && <p role="alert" className="text-sm font-medium text-bad">{bad.message}</p>}
    <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Saving…' : 'Save'}</button></form></Sheet>
}
