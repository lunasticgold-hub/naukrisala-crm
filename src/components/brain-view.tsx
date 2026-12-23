'use client'

import { Archive, BookOpen, Check, CircleHelp, ExternalLink, FilePlus2, History, LoaderCircle, Pencil, Pin, PinOff, RotateCcw, Search, Sparkles, ThumbsDown, ThumbsUp, Upload } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { askBrain, brainHelpful, decideBrain, markQuestion, pollQuestion, resolveQuestion, restoreBrain, saveBrain, searchBrain, setBrainStatus } from '@/lib/workspace-actions'
import { shortWhen } from '@/lib/leads'
import { PAGE_TYPES, typeLabel, type BrainHit, type BrainPage } from '@/lib/workspace'
import { Sheet, useToast } from './client'
import { Markdown, Snippet } from './md'
import { button, Field, Input, inputClass, Pill } from './ui'

export type Sec = { id: string; name: string; short: string; colour: string; count?: number; canPublish?: boolean }
type Q = { id: string; question: string; asked_by_name: string; status: string; created_at: string }

/* ---------------- Brain home ---------------- */
export function BrainHome({ sections, pinned, recent, startHere, drafts, questions, section, canQuestions, initialQ }: { sections: Sec[]; pinned: BrainHit[]; recent: BrainHit[]; startHere: { path: string; label: string; pages: BrainHit[] }[]; drafts: { id: string; title: string; kind: string }[]; questions: Q[] | null; section?: string; canQuestions: boolean; initialQ?: string }) {
  const [mode, setMode] = useState<'search' | 'ask'>('search'); const [q, setQ] = useState(initialQ ?? ''); const [hits, setHits] = useState<BrainHit[] | null>(null); const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<'browse' | 'questions'>('browse')
  const sec = sections.find((s) => s.id === section)
  const name = Object.fromEntries(sections.map((s) => [s.id, s]))
  useEffect(() => {
    if (mode !== 'search') return
    if (!q.trim() && !section) { setHits(null); return }
    setLoading(true); const t = setTimeout(() => searchBrain(q, section).then((h) => { setHits(h); setLoading(false) }), 180); return () => clearTimeout(t)
  }, [q, mode, section])
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">{sec ? <><Link href="/brain" className="text-muted hover:underline">Brain</Link> / {sec.name}</> : 'Brain'}</h1>
        <Link href={`/brain/new${section ? `?section=${section}` : ''}`} className={button('primary', 'sm')}><FilePlus2 size={18} /> New page</Link>
      </div>
      <div className="card mb-5 p-3 sm:p-4">
        <div role="tablist" className="mb-3 inline-flex rounded-[10px] bg-line/50 p-1">
          <button role="tab" aria-selected={mode === 'search'} onClick={() => setMode('search')} className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${mode === 'search' ? 'bg-surface shadow-card' : 'text-muted'}`}><Search size={16} /> Search</button>
          <button role="tab" aria-selected={mode === 'ask'} onClick={() => setMode('ask')} className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${mode === 'ask' ? 'bg-surface shadow-card' : 'text-muted'}`}><Sparkles size={16} /> Ask Brain</button>
        </div>
        {mode === 'search' ? (
          <label className="relative block"><Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} data-focus placeholder={sec ? `Search ${sec.short}` : 'Search SOPs, scripts, FAQs, notes…'} aria-label="Search Brain" className={inputClass + ' pl-10'} /></label>
        ) : <Ask />}
      </div>
      {mode === 'search' && hits ? (
        <section aria-label="Results">
          <h2 className="mb-2 text-sm font-semibold text-muted">{loading ? 'Searching…' : `${hits.length} ${hits.length === 1 ? 'page' : 'pages'}`}</h2>
          <Results hits={hits} name={name} />
          {!hits.length && !loading && <p className="card p-5 text-sm text-muted">Nothing found. Try fewer words, or <button onClick={() => setMode('ask')} className="font-semibold text-blue-text underline">ask Brain</button>.</p>}
        </section>
      ) : mode === 'search' && (
        <>
          {canQuestions && <div role="tablist" className="mb-4 flex rounded-[10px] border border-line bg-surface p-1">
            <button role="tab" aria-selected={tab === 'browse'} onClick={() => setTab('browse')} className={`h-10 flex-1 rounded-lg text-sm font-semibold ${tab === 'browse' ? 'bg-tint text-blue-text' : 'text-muted'}`}>Browse</button>
            <button role="tab" aria-selected={tab === 'questions'} onClick={() => setTab('questions')} className={`h-10 flex-1 rounded-lg text-sm font-semibold ${tab === 'questions' ? 'bg-tint text-blue-text' : 'text-muted'}`}>Unanswered questions {questions?.length ? `(${questions.length})` : ''}</button>
          </div>}
          {tab === 'questions' && questions ? <Questions list={questions} /> : (
            <div className="space-y-6">
              {drafts.length > 0 && <section><h2 className="mb-2 text-lg font-semibold">Waiting for you</h2><ul className="card divide-y divide-line">{drafts.map((d) => <li key={d.id + d.kind}><Link href={`/brain/${d.id}${d.kind === 'suggestion' ? '?tab=history' : ''}`} className="flex min-h-12 items-center gap-2 px-4 hover:bg-tint/60"><span className="min-w-0 flex-1 truncate font-medium">{d.title}</span><Pill tone={d.kind === 'suggestion' ? 'amber' : 'grey'}>{d.kind === 'suggestion' ? 'Suggested edit' : 'Draft'}</Pill></Link></li>)}</ul></section>}
              {!section && <section><h2 className="mb-2 text-lg font-semibold">Sections</h2>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{sections.map((s) => <li key={s.id}><Link href={`/brain?section=${s.id}`} className="card flex min-h-16 items-center gap-2.5 p-3 hover:border-blue"><span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: s.colour }} /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.short}</span><span className="text-xs text-muted">{s.count ?? 0} pages</span></span></Link></li>)}</ul></section>}
              {pinned.length > 0 && <section><h2 className="mb-2 text-lg font-semibold">Pinned</h2><Results hits={pinned} name={name} /></section>}
              {!section && startHere.some((p) => p.pages.length) && <section><h2 className="mb-1 text-lg font-semibold">Start here</h2><p className="mb-2 text-sm text-muted">New to the team? Read these first. They are also added to a new member’s tasks automatically.</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{startHere.filter((p) => p.pages.length).map((p) => <div key={p.path} className="card p-3"><h3 className="mb-1 px-1 text-sm font-semibold">{p.label}</h3><ol className="list-decimal pl-6 text-sm">{p.pages.map((h) => <li key={h.id} className="py-1"><Link href={`/brain/${h.id}`} className="font-medium text-blue-text hover:underline">{h.title}</Link></li>)}</ol></div>)}</div></section>}
              <section><h2 className="mb-2 text-lg font-semibold">{section ? 'All pages' : 'Recently updated'}</h2>{recent.length ? <Results hits={recent} name={name} /> : <p className="card p-5 text-sm text-muted">No pages here yet. Start with a New page.</p>}</section>
            </div>
          )}
        </>
      )}
    </div>
  )
}
function Results({ hits, name }: { hits: BrainHit[]; name: Record<string, Sec> }) {
  return (
    <ul className="card divide-y divide-line">{hits.map((h) => (
      <li key={h.id}><Link href={`/brain/${h.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-tint/60">
        <BookOpen size={18} className="mt-0.5 shrink-0 text-blue-text" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5"><span className="font-semibold">{h.title}</span>{h.status === 'draft' && <Pill tone="grey">Draft</Pill>}{h.pinned && <Pin size={13} className="text-blue-text" aria-label="Pinned" />}</span>
          {h.snippet && <span className="mt-0.5 line-clamp-2 block text-sm text-ink/80"><Snippet text={h.snippet} /></span>}
          <span className="mt-0.5 block text-xs text-muted">{name[h.section]?.short ?? h.section} · {typeLabel(h.page_type)} · updated {shortWhen(h.updated_at)}</span>
        </span>
      </Link></li>))}</ul>
  )
}

function Ask() {
  const [q, setQ] = useState(''); const [busy, go] = useTransition(); const toast = useToast()
  const [res, setRes] = useState<{ id: string; status: string; ai: boolean; hits: BrainHit[]; answer?: string | null; cited?: { id: string; title: string }[] } | null>(null)
  const [marked, setMarked] = useState(false); const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const poll = (id: string, tries = 0) => {
    timer.current = setTimeout(async () => {
      const p = await pollQuestion(id)
      if (!p) return
      if (p.status === 'queued' || p.status === 'processing') { if (tries < 45) poll(id, tries + 1); else setRes((r) => r && { ...r, status: 'search_only' }); return }
      setRes((r) => r && { ...r, status: p.status, answer: p.answer, cited: p.cited })
    }, 2000)
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!q.trim()) return; setMarked(false); go(async () => { const r = await askBrain(q); if (!r?.ok) { toast(r); return } const d = r.data as { id: string; status: string; ai: boolean; hits: BrainHit[] }; setRes(d); if (d.status === 'queued') poll(d.id) }) }}>
      <div className="flex gap-2"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. How do I explain the fee to a lead?" aria-label="Ask Brain a question" className={inputClass + ' flex-1'} />
        <button disabled={busy || q.trim().length < 3} className={button()}>{busy ? <LoaderCircle size={18} className="animate-spin" /> : <Sparkles size={18} />} Ask</button></div>
      {res && (
        <div className="mt-3 space-y-3">
          {res.status === 'queued' || res.status === 'processing' ? <p className="flex items-center gap-2 rounded-lg bg-tint p-3 text-sm text-blue-text"><LoaderCircle size={16} className="animate-spin" /> The free server’s AI is reading the closest pages… (usually under a minute)</p>
            : res.status === 'answered' ? <div className="rounded-xl border border-blue bg-tint/40 p-3"><p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-blue-text"><Sparkles size={14} /> Answer from Brain pages (local AI)</p><p className="whitespace-pre-line text-sm">{res.answer}</p>
                <p className="mt-2 text-xs font-semibold text-muted">Sources:</p><ul className="text-sm">{res.cited?.map((c) => <li key={c.id}><Link href={`/brain/${c.id}`} className="font-medium text-blue-text underline">{c.title}</Link></li>)}</ul></div>
            : res.status === 'no_answer' ? <p className="rounded-lg bg-warn-bg p-3 text-sm text-warn"><b>Brain doesn’t have this yet.</b> Your question is logged, so Admin or Tanisha can add a page for it. Nothing is made up.</p>
            : <p className="rounded-lg bg-line/60 p-3 text-sm"><b>Search results only.</b> {res.ai ? 'The AI did not answer in time.' : 'AI answers are off until the free server is running.'} These pages match your question best:</p>}
          {res.hits.length > 0 && res.status !== 'answered' && res.status !== 'queued' && res.status !== 'processing' && <Results hits={res.hits} name={{}} />}
          {!marked && res.status !== 'queued' && res.status !== 'processing' && res.status !== 'no_answer' && <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Did this answer it?</span>
            <button type="button" onClick={() => go(async () => { toast(await markQuestion(res.id, true)); setMarked(true) })} className={button('secondary', 'sm')}><ThumbsUp size={16} /> Yes</button>
            <button type="button" onClick={() => go(async () => { toast(await markQuestion(res.id, false)); setMarked(true) })} className={button('secondary', 'sm')}><ThumbsDown size={16} /> No</button></div>}
        </div>
      )}
    </form>
  )
}

function Questions({ list }: { list: Q[] }) {
  const [pick, setPick] = useState<Q | null>(null); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  if (!list.length) return <p className="card flex items-center gap-2 p-5 text-sm text-muted"><Check size={18} className="text-ok" /> No unanswered questions.</p>
  return (
    <>
      <ul className="card divide-y divide-line">{list.map((q) => (
        <li key={q.id} className="flex flex-wrap items-center gap-2 px-4 py-3"><CircleHelp size={18} className="text-warn" /><span className="min-w-0 flex-1"><span className="block font-medium">{q.question}</span><span className="text-xs text-muted">{q.asked_by_name} · {shortWhen(q.created_at)}</span></span>
          <button onClick={() => setPick(q)} className={button('secondary', 'sm')}>Link a page</button>
          <Link href={`/brain/new?title=${encodeURIComponent(q.question)}&question=${q.id}`} className={button('ghost', 'sm')}>Write one</Link>
          <button disabled={busy} onClick={() => go(async () => { toast(await resolveQuestion(q.id, null)); router.refresh() })} className={button('ghost', 'sm')}>Dismiss</button></li>))}</ul>
      {pick && <PagePicker title={`Answer: ${pick.question}`} onPick={(id) => go(async () => { toast(await resolveQuestion(pick.id, id)); setPick(null); router.refresh() })} onClose={() => setPick(null)} />}
    </>
  )
}
function PagePicker({ title, onPick, onClose }: { title: string; onPick: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<BrainHit[]>([])
  useEffect(() => { const t = setTimeout(() => searchBrain(q).then(setHits), 180); return () => clearTimeout(t) }, [q])
  return (
    <Sheet title={title} onClose={onClose}>
      <input data-focus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages" aria-label="Search pages" className={inputClass} />
      <ul className="mt-2 max-h-72 overflow-y-auto">{hits.map((h) => <li key={h.id}><button onClick={() => onPick(h.id)} className="flex min-h-12 w-full items-center rounded-lg px-3 text-left font-medium hover:bg-tint">{h.title}</button></li>)}</ul>
    </Sheet>
  )
}

/* ---------------- one page ---------------- */
type Version = { id: number; version: number | null; title: string; body: string; editor_name: string; change_note: string | null; base_version: number | null; status: string; decided_note: string | null; created_at: string }
export function BrainPageView({ page, section, owner, editorName, versions, tasks, related, canPublish, canEdit, startTab }: { page: BrainPage; section: Sec | undefined; owner: string | null; editorName: string | null; versions: Version[]; tasks: { id: string; title: string; status: string }[]; related: BrainHit[]; canPublish: boolean; canEdit: boolean; startTab: 'page' | 'history' }) {
  const [tab, setTab] = useState(startTab); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter(); const [voted, setVoted] = useState(false)
  const run = (fn: () => Promise<{ ok: boolean; message: string } | null>) => go(async () => { toast(await fn()); router.refresh() })
  const stale = Date.now() - new Date(page.updated_at).getTime() > 90 * 864e5
  return (
    <article>
      <Link href={`/brain${section ? `?section=${section.id}` : ''}`} className="-ml-2 mb-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text">← {section?.name ?? 'Brain'}</Link>
      <header className="mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-1.5"><Pill tone="blue">{typeLabel(page.page_type)}</Pill>{page.status === 'draft' && <Pill tone="grey">Draft: only editors see it</Pill>}{page.status === 'archived' && <Pill tone="grey">Archived</Pill>}{page.pinned && <Pill tone="blue"><Pin size={12} /> Pinned</Pill>}{page.start_here.length > 0 && <Pill tone="green">Start here</Pill>}</div>
        <h1 className="break-words text-2xl font-bold tracking-tight">{page.title}</h1>
        <p className="mt-1 text-sm text-muted">{section?.name} · Owner {owner ?? '—'} · updated {shortWhen(page.updated_at)}{editorName ? ` by ${editorName}` : ''} · version {page.version}</p>
        {stale && page.status === 'published' && <p className="mt-2 rounded-lg bg-warn-bg p-2 text-sm text-warn">Not updated in over 90 days. Check it is still correct.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {canEdit && page.status !== 'archived' && <Link href={`/brain/${page.id}/edit`} className={button('primary', 'sm')}><Pencil size={16} /> {canPublish || (page.status === 'draft') ? 'Edit' : 'Suggest an edit'}</Link>}
          {canPublish && page.status === 'draft' && <button disabled={busy} onClick={() => run(() => setBrainStatus(page.id, 'published'))} className={button('secondary', 'sm')}><Upload size={16} /> Publish</button>}
          {canPublish && page.status === 'published' && <button disabled={busy} onClick={() => run(() => setBrainStatus(page.id, 'published', !page.pinned))} className={button('secondary', 'sm')}>{page.pinned ? <><PinOff size={16} /> Unpin</> : <><Pin size={16} /> Pin</>}</button>}
          {canPublish && page.status !== 'archived' && <button disabled={busy} onClick={() => { if (confirm('Archive this page? It disappears from Brain but history is kept.')) run(() => setBrainStatus(page.id, 'archived')) }} className={button('ghost', 'sm')}><Archive size={16} /> Archive</button>}
          {canPublish && page.status === 'archived' && <button disabled={busy} onClick={() => run(() => setBrainStatus(page.id, 'published'))} className={button('secondary', 'sm')}>Restore page</button>}
        </div>
      </header>
      <div role="tablist" className="mb-4 flex rounded-[10px] border border-line bg-surface p-1">
        <button role="tab" aria-selected={tab === 'page'} onClick={() => setTab('page')} className={`h-10 flex-1 rounded-lg text-sm font-semibold ${tab === 'page' ? 'bg-tint text-blue-text' : 'text-muted'}`}>Page</button>
        <button role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')} className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold ${tab === 'history' ? 'bg-tint text-blue-text' : 'text-muted'}`}><History size={16} /> History {versions.some((v) => v.status === 'proposed') && <span className="rounded-full bg-warn px-1.5 text-xs text-white">{versions.filter((v) => v.status === 'proposed').length}</span>}</button>
      </div>
      {tab === 'page' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
          <div className="card min-w-0 p-5">
            {page.link_url && <a href={page.link_url} target="_blank" rel="noreferrer" className={button('secondary', 'sm') + ' mb-4'}><ExternalLink size={16} /> Open file / link</a>}
            {page.body.trim() ? <Markdown text={page.body} /> : <p className="text-sm text-muted">This page is empty.</p>}
            {page.page_type === 'script' && <p className="mt-4 border-t border-line pt-3 text-xs text-muted">Calling scripts also show on the call screen.</p>}
            <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
              {voted ? <span className="text-muted">Thanks for the feedback.</span> : <><span className="text-muted">Was this helpful?</span>
                <button disabled={busy} onClick={() => go(async () => { toast(await brainHelpful(page.id, true)); setVoted(true) })} className={button('secondary', 'sm')}><ThumbsUp size={16} /> Yes</button>
                <button disabled={busy} onClick={() => go(async () => { toast(await brainHelpful(page.id, false)); setVoted(true) })} className={button('secondary', 'sm')}><ThumbsDown size={16} /> No</button></>}
              <span className="ml-auto text-xs text-muted">{page.helpful_yes} found it helpful</span>
            </div>
          </div>
          <aside className="space-y-5">
            {page.tags.length > 0 && <div><h2 className="mb-1.5 text-sm font-semibold">Tags</h2><div className="flex flex-wrap gap-1.5">{page.tags.map((t) => <Link key={t} href={`/brain?q=${encodeURIComponent(t)}`} className="rounded-full bg-tint px-2.5 py-0.5 text-xs font-semibold text-blue-text">{t}</Link>)}</div></div>}
            <div><h2 className="mb-1.5 text-sm font-semibold">Tasks using this page</h2>{tasks.length ? <ul className="space-y-1 text-sm">{tasks.map((t) => <li key={t.id}><Link href={`/tasks?task=${t.id}`} className="text-blue-text hover:underline">{t.title}</Link></li>)}</ul> : <p className="text-sm text-muted">None yet. Link it from a task.</p>}</div>
            {related.length > 0 && <div><h2 className="mb-1.5 text-sm font-semibold">Related</h2><ul className="space-y-1 text-sm">{related.map((r) => <li key={r.id}><Link href={`/brain/${r.id}`} className="text-blue-text hover:underline">{r.title}</Link></li>)}</ul></div>}
          </aside>
        </div>
      ) : <VersionList page={page} versions={versions} canPublish={canPublish} canRestore={canPublish || page.status === 'draft'} run={run} busy={busy} />}
    </article>
  )
}

/** Line diff (longest common subsequence). Small pages only, so this is fast enough. */
function diff(a: string, b: string) {
  const x = a.split('\n'), y = b.split('\n'); const m = x.length, n = y.length
  if (m * n > 400000) return [{ t: 'same' as const, s: '(Page too long to compare line by line.)' }]
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1))
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: { t: 'same' | 'add' | 'del'; s: string }[] = []; let i = 0, j = 0
  while (i < m && j < n) { if (x[i] === y[j]) { out.push({ t: 'same', s: x[i] }); i++; j++ } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: 'del', s: x[i++] }); else out.push({ t: 'add', s: y[j++] }) }
  while (i < m) out.push({ t: 'del', s: x[i++] }); while (j < n) out.push({ t: 'add', s: y[j++] })
  return out
}
function VersionList({ page, versions, canPublish, canRestore, run, busy }: { page: BrainPage; versions: Version[]; canPublish: boolean; canRestore: boolean; run: (fn: () => Promise<{ ok: boolean; message: string } | null>) => void; busy: boolean }) {
  const [show, setShow] = useState<Version | null>(null); const [note, setNote] = useState('')
  const saved = versions.filter((v) => v.status === 'saved' || v.status === 'accepted').sort((a, b) => (b.version ?? 0) - (a.version ?? 0))
  const prev = (v: Version) => (v.status === 'proposed' ? { body: page.body } : saved.find((s) => (s.version ?? 0) < (v.version ?? 0)))
  const lines = useMemo(() => (show ? diff(prev(show)?.body ?? '', show.body) : []), [show]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <ul className="card divide-y divide-line">{[...versions.filter((v) => v.status === 'proposed'), ...saved, ...versions.filter((v) => v.status === 'rejected')].map((v) => (
        <li key={v.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
          <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-1.5 font-medium">{v.status === 'proposed' ? <Pill tone="amber">Suggested edit</Pill> : v.status === 'rejected' ? <Pill tone="grey">Declined</Pill> : <span>Version {v.version}</span>}{v.version === page.version && v.status !== 'proposed' && <Pill tone="green">Current</Pill>}</span>
            <span className="block text-xs text-muted">{v.editor_name} · {shortWhen(v.created_at)}{v.change_note ? ` · “${v.change_note}”` : ''}{v.decided_note ? ` · Reply: ${v.decided_note}` : ''}</span></span>
          <button onClick={() => setShow(v)} className={button('secondary', 'sm')}>See changes</button>
          {v.status === 'proposed' && canPublish && <>
            <button disabled={busy} onClick={() => run(() => decideBrain(v.id, true, note, page.id))} className={button('primary', 'sm')}><Check size={16} /> Publish</button>
            <button disabled={busy} onClick={() => { const r = prompt('Why not? (optional, they will see it)') ?? ''; run(() => decideBrain(v.id, false, r, page.id)) }} className={button('ghost', 'sm')}>Decline</button></>}
          {canRestore && (v.status === 'saved' || v.status === 'accepted') && v.version !== page.version && <button disabled={busy} onClick={() => { if (confirm(`Restore version ${v.version}? It becomes a new version; nothing is lost.`)) run(() => restoreBrain(page.id, v.version!)) }} className={button('ghost', 'sm')}><RotateCcw size={16} /> Restore</button>}
        </li>))}</ul>
      {show && <Sheet title={show.status === 'proposed' ? 'Suggested changes' : `Version ${show.version}`} onClose={() => setShow(null)}>
        {show.title !== page.title && <p className="mb-2 text-sm">Title: <b>{show.title}</b></p>}
        <pre className="max-h-[60dvh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line p-2 font-sans text-sm">{lines.map((l, i) => <div key={i} className={l.t === 'add' ? 'bg-ok-bg text-ok' : l.t === 'del' ? 'bg-bad-bg text-bad line-through' : ''}>{l.t === 'add' ? '+ ' : l.t === 'del' ? '− ' : '  '}{l.s || ' '}</div>)}</pre>
        <p className="mt-2 text-xs text-muted">Green lines are added, red lines removed, compared with the {show.status === 'proposed' ? 'current page' : 'version before'}.</p>
        {show.status === 'proposed' && canPublish && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reply to the author (optional)" aria-label="Reply" className={inputClass + ' mt-3'} />}
      </Sheet>}
    </>
  )
}

/* ---------------- editor ---------------- */
export function BrainEditor({ page, sections, start, canPublishIn, isAdmin, question }: { page: BrainPage | null; sections: Sec[]; start: { section?: string; title?: string }; canPublishIn: string[]; isAdmin: boolean; question?: string }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [err, setErr] = useState<{ message: string; field?: string } | null>(null)
  const [body, setBody] = useState(page?.body ?? ''); const [preview, setPreview] = useState(false); const [sec, setSec] = useState(page?.section ?? start.section ?? sections[0]?.id)
  const ref = useRef<HTMLTextAreaElement>(null)
  const pub = canPublishIn.includes(sec) && (!page || canPublishIn.includes(page.section))
  const directEdit = !page || pub || (page.status === 'draft')
  const wrap = (before: string, after = '', line = false) => {
    const el = ref.current; if (!el) return
    const s = el.selectionStart, e = el.selectionEnd, v = body
    const next = line ? v.slice(0, v.lastIndexOf('\n', s - 1) + 1) + before + v.slice(v.lastIndexOf('\n', s - 1) + 1) : v.slice(0, s) + before + v.slice(s, e) + after + v.slice(e)
    setBody(next); requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = e + before.length + (line ? 0 : after.length) })
  }
  const save = (publish: boolean, f: HTMLFormElement) => {
    const d = new FormData(f)
    const p = { id: page?.id, title: String(d.get('title')), body, section: sec, page_type: String(d.get('page_type')), tags: String(d.get('tags')).split(',').map((t) => t.trim()).filter(Boolean),
      link_url: String(d.get('link_url') ?? ''), change_note: String(d.get('change_note') ?? ''), publish, base_version: page?.version, pinned: d.get('pinned') === 'on', start_here: d.getAll('start_here').map(String) }
    go(async () => {
      const r = await saveBrain(p)
      if (!r?.ok) { setErr(r); return }
      toast(r)
      const id = (r.data as { id: string }).id
      if (question) await resolveQuestion(question, id)
      router.push(`/brain/${id}`); router.refresh()
    })
  }
  const allSecs = sections.filter((s) => s.id !== 'finance' || isAdmin)
  return (
    <form onSubmit={(e) => e.preventDefault()} className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-[22px] font-bold tracking-tight">{page ? (directEdit ? 'Edit page' : 'Suggest an edit') : 'New Brain page'}</h1>
      {page && !directEdit && <p className="rounded-lg bg-tint p-3 text-sm text-blue-text">Your changes go to the department lead as a suggestion. They publish it, and you are notified.</p>}
      <Field label="Title" error={err?.field === 'title' ? err.message : undefined}><Input name="title" data-focus defaultValue={page?.title ?? start.title ?? ''} maxLength={200} /></Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Section"><select value={sec} onChange={(e) => setSec(e.target.value)} disabled={Boolean(page && !pub)} className={inputClass}>{allSecs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Type"><select name="page_type" defaultValue={page?.page_type ?? 'sop'} className={inputClass}>{PAGE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      </div>
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium">Content</span>
          <div className="flex flex-wrap gap-1">{[['H', () => wrap('## ', '', true)], ['B', () => wrap('**', '**')], ['•', () => wrap('- ', '', true)], ['☐', () => wrap('- [ ] ', '', true)], ['1.', () => wrap('1. ', '', true)], ['Link', () => wrap('[', '](https://)')]].map(([l, fn]) => <button key={l as string} type="button" onClick={fn as () => void} className="h-9 min-w-9 rounded-lg border border-line px-2 text-sm font-semibold hover:bg-tint">{l as string}</button>)}
            <button type="button" onClick={() => setPreview(!preview)} aria-pressed={preview} className={`h-9 rounded-lg border px-3 text-sm font-semibold ${preview ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>Preview</button></div></div>
        {preview ? <div className="card min-h-64 p-4"><Markdown text={body} /></div>
          : <textarea ref={ref} value={body} onChange={(e) => setBody(e.target.value)} rows={16} aria-label="Content" placeholder={'Write steps, scripts or answers.\n\n## Heading\n- bullet\n- [ ] checklist\n**bold**  [link](https://…)'} className={inputClass + ' h-auto py-2 font-mono text-sm leading-relaxed'} />}
        <p className="mt-1 text-xs text-muted">Simple formatting: ## heading, - bullet, - [ ] checklist, **bold**, [text](link), tables with |.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Tags (comma separated)"><Input name="tags" defaultValue={page?.tags.join(', ') ?? ''} placeholder="script, demo, fees" /></Field>
        <Field label="File or link (optional)" error={err?.field === 'link_url' ? err.message : undefined}><Input name="link_url" inputMode="url" defaultValue={page?.link_url ?? ''} placeholder="https://drive.google.com/…" /></Field>
      </div>
      {pub && <fieldset className="card space-y-2 p-4"><legend className="px-1 text-sm font-semibold">For editors</legend>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" name="pinned" defaultChecked={page?.pinned} className="size-5" /> Pin this page in its section</label>
        <p className="text-sm font-medium">Start here for…</p>
        <div className="flex flex-wrap gap-x-4">{[{ id: 'everyone', short: 'Everyone' }, ...sections.filter((s) => !['company', 'decisions', 'meetings', 'finance'].includes(s.id))].map((s) => <label key={s.id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="start_here" value={s.id} defaultChecked={page?.start_here.includes(s.id)} className="size-5" /> {s.short}</label>)}</div>
        <p className="text-xs text-muted">Start-here pages are added as reading tasks for new members of that team.</p>
      </fieldset>}
      {page && <Field label="What did you change? (optional)"><Input name="change_note" placeholder="e.g. Updated the fee line" /></Field>}
      {err && err.field !== 'title' && err.field !== 'link_url' && <p role="alert" className={`rounded-lg p-3 text-sm font-medium ${err.field === 'conflict' ? 'bg-warn-bg text-warn' : 'text-bad'}`}>{err.message}</p>}
      <div className="flex flex-wrap gap-2">
        {directEdit && pub && <button type="button" disabled={busy} onClick={(e) => save(true, e.currentTarget.form!)} className={button()}>{busy ? 'Saving…' : 'Publish'}</button>}
        {directEdit && (!page || page.status === 'draft') && <button type="button" disabled={busy} onClick={(e) => save(false, e.currentTarget.form!)} className={button(pub ? 'secondary' : 'primary')}>{pub ? 'Save as draft' : page ? 'Save draft' : 'Save draft for review'}</button>}
        {!directEdit && <button type="button" disabled={busy} onClick={(e) => save(false, e.currentTarget.form!)} className={button()}>{busy ? 'Sending…' : 'Send suggestion'}</button>}
        <button type="button" onClick={() => router.back()} className={button('ghost')}>Cancel</button>
      </div>
      {!pub && !page && <p className="text-sm text-muted">Your page is saved as a draft. The department lead, a Manager or Admin publishes it.</p>}
    </form>
  )
}
