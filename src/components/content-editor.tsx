'use client'

import { CircleAlert, CircleCheck, LoaderCircle, Plus, RotateCcw, Trash2, Upload as UploadIcon, X, ArrowUp } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { draftProblems, orderMedia, removeMedia, saveDraft, submitContent } from '@/lib/content-actions'
import { designLabel, EMPTY, parseTags, type Fields, type Item, type Media } from '@/lib/content'
import { fileProblem, sendFile, type Send, type SendState } from '@/lib/content-upload'
import { useToast } from './client'
import { CopyButton, Preview } from './content-bits'
import { button, Field, inputClass } from './ui'

const area = inputClass + ' h-auto py-2.5'
const Card = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="card space-y-4 p-4"><h2 className="font-semibold">{title}</h2>{children}</section>
type Backup = { rev: number; fields: Fields }

/** The owner's own draft. Text saves by itself; a failed upload never touches it. */
export function Editor({ item, media, urls, draft, visuals, onBack }: { item: Item; media: Media[]; urls: Record<string, string>; draft: { fields: Partial<Fields>; rev: number } | null; visuals: string[]; onBack?: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const key = `content-draft-${item.id}`
  const [f, setF] = useState<Fields>({ ...EMPTY, ...draft?.fields }); const [tags, setTags] = useState((draft?.fields.hashtags ?? []).map((t) => '#' + t).join(' '))
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'offline' | 'conflict'>('saved'); const [why, setWhy] = useState(''); const [todo, setTodo] = useState<string[] | null>(null); const [asked, setAsked] = useState(false); const [old, setOld] = useState<Fields | null>(null)
  const [sending, setSending] = useState(0)
  const rev = useRef(draft?.rev ?? 0), latest = useRef(f), line = useRef<Promise<boolean>>(Promise.resolve(true)), stop = useRef(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined); const player = useRef<HTMLVideoElement>(null)
  const check = useCallback(() => draftProblems(item.id).then((x) => x && setTodo(x)), [item.id])
  const keep = (x: Fields | null) => { try { if (x) localStorage.setItem(key, JSON.stringify({ rev: rev.current, fields: x } satisfies Backup)); else localStorage.removeItem(key) } catch { /* private window: the server copy is enough */ } }
  useEffect(() => { void check() }, [check, media.map((m) => m.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // text typed here that never reached the server
    try { const b = JSON.parse(localStorage.getItem(key) ?? 'null') as Backup | null; if (b?.fields && JSON.stringify(b.fields) !== JSON.stringify({ ...EMPTY, ...draft?.fields })) setOld({ ...EMPTY, ...b.fields }); else localStorage.removeItem(key) } catch { /* nothing to restore */ }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // One save at a time, always with the newest text.
  const save = useCallback((): Promise<boolean> => (line.current = line.current.then(async () => {
    if (stop.current) return false
    clearTimeout(timer.current); const now = latest.current; setState('saving')
    const r = await saveDraft(item.id, rev.current, now).catch(() => null)
    if (r?.ok) { rev.current = Number(r.data); if (latest.current === now) { setState('saved'); keep(null) } else setState('dirty'); void check(); return true }
    if (r?.field === 'rev') { stop.current = true; setState('conflict'); setWhy(r.message); return false }
    setState('offline'); setWhy(r?.message ?? 'No connection. Your text is kept in this browser and will be saved.'); timer.current = setTimeout(() => void save(), 8000); return false
  })), [item.id, check]) // eslint-disable-line react-hooks/exhaustive-deps
  const change = (p: Partial<Fields>) => { const x = { ...latest.current, ...p }; latest.current = x; setF(x); if (stop.current) return; setState('dirty'); keep(x); clearTimeout(timer.current); timer.current = setTimeout(() => void save(), 1500) }
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => change({ [k]: e.target.value })
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { if (state === 'saved' && !sending) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h) }, [state, sending])
  const submit = () => go(async () => {
    setAsked(true); if (!(await save())) { toast({ ok: false, message: 'Your text is not saved yet. Wait a moment and try again.' }); return }
    const r = await submitContent(item.id, item.current_version, rev.current)
    if (r?.ok) { toast(r); keep(null); router.replace(`/content/${item.id}?v=${r.data}`); router.refresh(); onBack?.() }
    else if (r?.field === 'problems') { setTodo(r.message.split('\n')); toast({ ok: false, message: 'Some things need correcting first. See the list.' }) }
    else toast(r)
  })
  const reel = item.format === 'reel', story = item.format === 'story', video = media.find((m) => m.kind === 'video'), covers = media.filter((m) => m.kind === 'cover').sort((a, b) => a.pos - b.pos), cover = covers[0], images = media.filter((m) => m.kind === 'image').sort((a, b) => a.pos - b.pos)
  const soft = video ? [!reel && video.width && video.width < 1080 && `The video is ${video.width} × ${video.height}. 1080 × 1920 looks sharper.`, video.seconds && video.seconds > 90 && 'The video is longer than 90 seconds.'].filter(Boolean) as string[] : []
  const count = (n: number) => setSending((s) => s + n)
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(17rem,22rem)_1fr]">
      <div className="space-y-4 lg:sticky lg:top-20">
        <Preview media={media} cover={cover} urls={urls} format={item.format} player={player} />
        {soft.map((x) => <p key={x} className="flex gap-2 rounded-lg bg-warn-bg p-3 text-sm text-warn"><CircleAlert size={18} className="shrink-0" /> {x}</p>)}
        <section className="card space-y-3 p-4">
          {(reel || story) && <Slot item={item.id} kind="video" label={video ? 'Replace video' : 'Upload video'} hint={reel ? 'Full quality: 1080 × 1920 or higher, up to 50 MB. We never compress it.' : 'Vertical 9:16, 1080 × 1920. MP4, MOV or WebM, up to 50 MB.'} accept="video/mp4,video/quicktime,video/webm,.mov,.mp4" count={count} />}
          {reel && <Field label="Full-quality video link (if it is over 50 MB)" hint="Upload a smaller copy above, and paste the Google Drive link to the original here. Share it with Tanisha and Abhigyan."><input value={f.master_url} onChange={set('master_url')} maxLength={600} inputMode="url" placeholder="https://drive.google.com/…" className={inputClass} /></Field>}
          {!reel && <Slot item={item.id} kind="image" label={item.format === 'static' ? (images.length ? 'Add another image' : 'Upload image') : item.format === 'carousel' ? 'Add slides' : 'Add image'} hint="JPG, PNG or WebP, up to 10 MB each." accept="image/jpeg,image/png,image/webp" many count={count} />}
          {images.length > 0 && <ul className="divide-y divide-line rounded-xl border border-line">{images.map((m, x) => <li key={m.id} className="flex min-h-12 items-center gap-2 px-2 py-1 text-sm"><b className="w-5 text-center tabular-nums">{x + 1}</b>{urls[m.id] && <img src={urls[m.id]} alt="" className="size-9 rounded object-cover" />}<span className="min-w-0 flex-1 truncate">{m.name}</span>
            <button aria-label={`Move ${m.name} up`} disabled={x === 0 || busy} onClick={() => go(async () => { const ids = images.map((i) => i.id); [ids[x - 1], ids[x]] = [ids[x], ids[x - 1]]; await orderMedia(item.id, ids); router.refresh() })} className="flex size-10 items-center justify-center rounded-lg hover:bg-tint disabled:opacity-30"><ArrowUp size={16} /></button>
            <button aria-label={`Remove ${m.name}`} disabled={busy} onClick={() => go(async () => { toast(await removeMedia(m.id, item.id)); router.refresh() })} className="flex size-10 items-center justify-center rounded-lg text-bad hover:bg-bad-bg"><Trash2 size={16} /></button></li>)}</ul>}
          {reel && <div><h2 className="font-semibold">Two reel covers</h2><p className="mb-2 mt-0.5 text-sm text-muted">Make them in two different styles. Tanisha and Abhigyan choose the one to post.</p>
            <div className="grid grid-cols-2 gap-3">{[1, 2].map((k) => { const c = covers.find((m) => m.pos === k); return <div key={k} className="min-w-0 space-y-2"><div className="flex aspect-[9/16] items-center justify-center overflow-hidden rounded-xl bg-line/50">{c && urls[c.id] ? <img src={urls[c.id]} alt={`Cover ${k}`} className="size-full object-contain" /> : <span className="text-sm text-muted">Cover {k}</span>}</div>
              <Slot item={item.id} kind="cover" slot={k} label={c ? `Replace cover ${k}` : `Add cover ${k}`} hint={c ? `${c.width} × ${c.height}` : '1080 × 1920'} accept="image/jpeg,image/png,image/webp" small count={count} /></div> })}</div></div>}
          {!reel && <Slot item={item.id} kind="cover" label={cover ? 'Replace cover' : 'Add cover (optional)'} hint={cover ? `Cover: ${cover.name}` : undefined} accept="image/jpeg,image/png,image/webp" small count={count} />}
          {!reel && cover && <button disabled={busy} onClick={() => go(async () => { toast(await removeMedia(cover.id, item.id)); router.refresh() })} className={button('ghost', 'sm') + ' text-bad'}><Trash2 size={16} /> Remove cover</button>}
        </section>
      </div>
      <div className="min-w-0 space-y-4 pb-24 lg:pb-0">
        {old && <div className="rounded-xl bg-warn-bg p-3 text-sm text-warn"><b>Unsaved text was found in this browser.</b> Use it, or keep the saved draft?
          <div className="mt-2 flex gap-2"><button onClick={() => { change(old); setTags(old.hashtags.map((t) => '#' + t).join(' ')); setOld(null) }} className={button('primary', 'sm')}>Use the unsaved text</button><button onClick={() => { setOld(null); keep(null) }} className={button('secondary', 'sm')}>Keep the saved draft</button></div></div>}
        <Card title={reel ? 'Script' : 'Text on the design'}>
          {(reel || item.format === 'carousel') && <Field label={reel ? 'Hook (first 3 seconds)' : 'Hook (first slide)'}><textarea rows={2} value={f.hook} onChange={set('hook')} maxLength={600} className={area} /></Field>}
          {reel ? <><Field label="Script or voiceover text"><textarea rows={8} value={f.script} onChange={set('script')} maxLength={8000} className={area} /></Field><Field label="Ending"><textarea rows={2} value={f.ending} onChange={set('ending')} maxLength={600} className={area} /></Field></>
            : <Field label={designLabel(item.format)}><textarea rows={6} value={f.design} onChange={set('design')} maxLength={8000} placeholder={item.format === 'carousel' ? 'Slide 1: …\nSlide 2: …' : ''} className={area} /></Field>}
          <Field label="Visual idea" hint="A few words, so we do not repeat the same look."><input list="visuals" value={f.visual} onChange={set('visual')} maxLength={80} placeholder="Example: two customer files side by side" className={inputClass} /></Field><datalist id="visuals">{visuals.map((v) => <option key={v} value={v} />)}</datalist>
        </Card>
        <Card title="Post">
          {!story && <Field label="Post caption" hint={`The text under the post, not inside the video. ${f.caption.length} / 2200`}><textarea rows={5} value={f.caption} onChange={set('caption')} maxLength={2200} className={area} /></Field>}
          {reel && <p className="rounded-lg bg-tint p-3 text-sm">Do not burn captions or subtitles into the video.</p>}
          <div><Field label="Hashtags" hint={f.hashtags.length ? `${f.hashtags.length} hashtags, repeats removed` : 'Type with or without #'}><textarea rows={2} value={tags} onChange={(e) => { setTags(e.target.value); change({ hashtags: parseTags(e.target.value) }) }} onBlur={() => setTags(f.hashtags.map((t) => '#' + t).join(' '))} className={area} /></Field>
            {f.hashtags.length > 0 && <div className="mt-2"><CopyButton text={f.hashtags.map((t) => '#' + t).join(' ')} label="Copy hashtags" /></div>}</div>
          <Field label="One CTA"><input value={f.cta} onChange={set('cta')} maxLength={200} placeholder={item.cta ?? 'Example: Book a free demo'} className={inputClass} /></Field>
          <Field label="CTA link (if any)"><input value={f.cta_url} onChange={set('cta_url')} inputMode="url" placeholder="https://naukrisala.in/…" className={inputClass} /></Field>
        </Card>
        <Card title="Sources for facts and figures">
          {f.sources.map((s, x) => { const up = (p: Partial<typeof s>) => change({ sources: f.sources.map((y, z) => (z === x ? { ...y, ...p } : y)) }); return (
            <fieldset key={x} className="space-y-3 rounded-xl border border-line p-3"><div className="flex items-center justify-between"><legend className="text-sm font-semibold">Fact {x + 1}</legend><button type="button" aria-label={`Remove fact ${x + 1}`} onClick={() => change({ sources: f.sources.filter((_, z) => z !== x) })} className="flex size-10 items-center justify-center rounded-lg text-muted hover:bg-bad-bg hover:text-bad"><X size={16} /></button></div>
              <Field label="The fact or figure"><input value={s.claim} onChange={(e) => up({ claim: e.target.value })} maxLength={400} className={inputClass} /></Field><Field label="Full reference" hint="Document, date and link. Only the team sees this."><textarea rows={2} value={s.reference} onChange={(e) => up({ reference: e.target.value })} maxLength={800} className={area} /></Field>
              <Field label="Credit on screen" hint="One or two words" error={s.credit.trim().split(/\s+/).length > 2 ? 'Use one or two words, for example RBI.' : undefined}><input value={s.credit} onChange={(e) => up({ credit: e.target.value })} maxLength={40} placeholder="RBI" className={inputClass} /></Field></fieldset>) })}
          <button type="button" onClick={() => change({ sources: [...f.sources, { claim: '', reference: '', credit: '' }], no_facts: false })} className={button('secondary', 'sm')}><Plus size={16} /> Add a fact</button>
          {!f.sources.length && <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" checked={f.no_facts} onChange={(e) => change({ no_facts: e.target.checked })} className="size-5" /> No facts or figures used</label>}
        </Card>
        <Card title="Extra (optional)">
          <Field label="Note for reviewers"><textarea rows={2} value={f.note} onChange={set('note')} maxLength={2000} className={area} /></Field>
          <Field label="Editable project or asset link"><input value={f.project_url} onChange={set('project_url')} inputMode="url" placeholder="https://…" className={inputClass} /></Field>
        </Card>
        {todo && (todo.length > 0 ? <section className={`rounded-xl p-4 text-sm ${asked ? 'bg-bad-bg text-bad' : 'bg-warn-bg text-warn'}`} role={asked ? 'alert' : undefined}><h2 className="font-semibold">Before you can submit</h2><ul className="mt-1.5 list-disc space-y-1 pl-5">{todo.map((x) => <li key={x}>{x}</li>)}</ul></section>
          : <p className="flex items-center gap-2 rounded-xl bg-ok-bg p-4 text-sm font-semibold text-ok"><CircleCheck size={18} /> Everything needed is here.</p>)}
        {(state === 'offline' || state === 'conflict') && <p role="alert" className="rounded-lg bg-bad-bg p-3 text-sm font-medium text-bad">{why}</p>}
        <div className="fixed inset-x-0 bottom-16 z-20 flex flex-wrap items-center gap-2 border-t border-line bg-surface p-3 sm:static sm:rounded-xl sm:border">
          <span role="status" className="mr-auto flex items-center gap-1.5 text-sm text-muted">{state === 'saving' ? <><LoaderCircle size={16} className="animate-spin" /> Saving…</> : state === 'saved' ? <><CircleCheck size={16} className="text-ok" /> Draft saved</> : state === 'dirty' ? 'Not saved yet' : 'Not saved'}</span>
          {onBack && <button onClick={onBack} className={button('ghost', 'sm')}>Close</button>}
          <button disabled={busy || state === 'conflict'} onClick={() => go(async () => { if (await save()) toast({ ok: true, message: 'Draft saved.' }) })} className={button('secondary', 'sm') + ' max-sm:hidden'}>Save draft</button>
          <button disabled={busy || sending > 0 || state === 'conflict'} onClick={submit} className={button('primary', 'sm')}>{busy ? 'Working…' : sending > 0 ? 'Uploading…' : item.current_version ? `Submit version ${item.current_version + 1}` : 'Submit for review'}</button>
        </div>
      </div>
    </div>
  )
}

type Job = { id: number; file: File; s: SendState; send?: Send }
function Slot({ item, kind, slot = 1, label, hint, accept, many, small, count }: { item: string; kind: 'video' | 'image' | 'cover'; slot?: number; label: string; hint?: string; accept: string; many?: boolean; small?: boolean; count: (n: number) => void }) {
  const router = useRouter(); const [jobs, setJobs] = useState<Job[]>([]); const [err, setErr] = useState(''); const n = useRef(0); const live = useRef(new Set<number>())
  const track = (id: number, on: boolean) => { if (on && !live.current.has(id)) { live.current.add(id); count(1) } if (!on && live.current.delete(id)) count(-1) }
  const start = (file: File) => {
    const bad = fileProblem(file, kind); if (bad) { setErr(`${file.name}: ${bad}`); return }
    const id = ++n.current; setJobs((j) => [...(many ? j : j.filter((x) => { if (x.s.state !== 'done') x.send?.cancel(); track(x.id, false); return false })), { id, file, s: { pct: 0, state: 'sending' } }]); track(id, true)
    const send = sendFile(item, kind, file, (s) => { track(id, s.state === 'sending'); setJobs((j) => (s.state === 'done' ? j.filter((x) => x.id !== id) : j.map((x) => (x.id === id ? { ...x, s } : x)))); if (s.state === 'done') router.refresh() }, slot)
    setJobs((j) => j.map((x) => (x.id === id ? { ...x, send } : x)))
  }
  return (
    <div>
      <label className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-line px-3.5 hover:border-blue has-[:focus-visible]:outline-2 ${small ? 'min-h-12' : 'min-h-16'}`}><UploadIcon size={small ? 18 : 22} className="shrink-0 text-blue-text" aria-hidden /><span className="min-w-0"><span className="block text-sm font-semibold">{label}</span>{hint && <span className="block break-words text-xs text-muted">{hint}</span>}</span>
        <input type="file" accept={accept} multiple={many} className="sr-only" onChange={(e) => { setErr(''); [...(e.target.files ?? [])].forEach(start); e.target.value = '' }} /></label>
      {err && <p role="alert" className="mt-2 text-sm font-medium text-bad">{err}</p>}
      {jobs.map((j) => <div key={j.id} className="mt-2 rounded-xl border border-line p-3 text-sm"><div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium">{j.file.name}</span><span className="tabular-nums text-muted">{j.s.pct}%</span></div>
        <div role="progressbar" aria-label={`Uploading ${j.file.name}`} aria-valuenow={j.s.pct} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-2 overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full transition-all ${j.s.state === 'failed' ? 'bg-bad' : 'bg-blue'}`} style={{ width: `${Math.max(3, j.s.pct)}%` }} /></div>
        {j.s.state === 'failed' && <p role="alert" className="mt-2 font-medium text-bad">{j.s.message}</p>}
        <div className="mt-2 flex gap-2">{j.s.state === 'failed' && <button onClick={() => j.send?.retry()} className={button('primary', 'sm')}><RotateCcw size={16} /> Try again</button>}<button onClick={() => { j.send?.cancel(); track(j.id, false); setJobs((x) => x.filter((y) => y.id !== j.id)) }} className={button('ghost', 'sm')}>Cancel</button></div></div>)}
    </div>
  )
}
