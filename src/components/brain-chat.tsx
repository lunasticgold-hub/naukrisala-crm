'use client'

import { BookOpen, Check, ChevronLeft, Contact, Copy, History, ListChecks, LoaderCircle, Maximize2, MessageSquarePlus, SendHorizontal, Sparkles, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { brainStatus, listChats, openChat, rateAnswer, runAiAction } from '@/lib/brain-actions'
import type { AiAction, Chat, Citation, Msg } from '@/lib/brain-types'
import { ago } from '@/lib/leads'
import { useToast } from './client'
import { Markdown } from './md'
import { button } from './ui'

type Focus = { task?: string; lead?: string; label?: string }
const Ctx = createContext<(f: Focus) => void>(() => {})
/** Opens Brain chat: full screen on phones, a side panel on laptops. */
export const useBrain = () => useContext(Ctx)
export function BrainProvider({ children }: { children: ReactNode }) {
  const router = useRouter(); const [panel, setPanel] = useState<(Focus & { n: number }) | null>(null)
  const open = useCallback((f: Focus) => {
    const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString()
    if (innerWidth < 1024 || location.pathname === '/brain/chat') { setPanel(null); router.push('/brain/chat' + (p ? '?' + p : '')) } else setPanel((x) => ({ ...f, n: (x?.n ?? 0) + 1 }))
  }, [router])
  return (
    <Ctx value={open}><div className={panel ? '2xl:pr-[420px]' : ''}>{children}</div>
      {panel && <aside aria-label="Brain chat" className="fixed inset-y-0 right-0 z-40 hidden w-[420px] border-l border-line bg-surface shadow-xl lg:block"><BrainChat key={panel.n} focus={panel} variant="panel" onClose={() => setPanel(null)} /></aside>}
    </Ctx>
  )
}

const ICON = { brain: BookOpen, task: ListChecks, lead: Contact }
const link = (c: Citation) => (c.kind === 'brain' ? `/brain/${c.id}` : c.kind === 'task' ? `/tasks?task=${c.id}` : `/leads/${c.id}`)
const plain = (t: string) => t.replace(/ ?\[\d+\]\(\/[^)]*\)/g, '').replace(/\*\*([^*]+)\*\*/g, '$1').trim()
const quote = (t: string) => plain(t).split('\n').filter((l) => l.startsWith('>')).map((l) => l.replace(/^>\s?/, '')).join('\n').trim()
const START = ['How do I handle a fee objection?', 'Explain my blocked task', 'Draft a WhatsApp follow-up for a demo no-show', 'What is today’s demo process?']
const TASK = ['Explain the steps for this task', 'Split this into subtasks', 'I am blocked. What are my options?', 'Draft the message I need to send', 'How long should this take?', 'Make a checklist']
const LEAD = ['Summarise this lead', 'What is the next best action?', 'Write a reply to their objection', 'Draft a WhatsApp follow-up']

export function BrainChat({ focus = {}, chatId, firstQ, variant, onClose }: { focus?: Focus; chatId?: string; firstQ?: string; variant: 'page' | 'panel'; onClose?: () => void }) {
  const toast = useToast(); const router = useRouter()
  const [chat, setChat] = useState<string | null>(chatId ?? null); const [msgs, setMsgs] = useState<Msg[]>([]); const [q, setQ] = useState(''); const [live, setLive] = useState<string | null>(null); const [err, setErr] = useState('')
  const [chats, setChats] = useState<Chat[]>([]); const [history, setHistory] = useState(false); const [st, setSt] = useState<Awaited<ReturnType<typeof brainStatus>> | null>(null)
  const [now, setNow] = useState<Focus>(focus); const [readOnly, setReadOnly] = useState(false); const [loading, setLoading] = useState(Boolean(chatId))
  const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null); const sent = useRef(false); const stop = useRef<AbortController | null>(null)
  const page = variant === 'page'
  const url = useCallback((id: string | null) => { if (page) window.history.replaceState(null, '', '/brain/chat' + (id ? `?chat=${id}` : '')) }, [page])

  const load = useCallback(async (id: string) => {
    setLoading(true); setHistory(false); setErr('')
    const d = await openChat(id); setLoading(false)
    if (!d) { setErr('This chat is not available.'); setChat(null); return }
    const list = await listChats(); setChats(list)
    setChat(id); setMsgs(d.messages); setNow({ task: d.chat.task_id ?? undefined, lead: d.chat.lead_id ?? undefined, label: undefined }); setReadOnly(!list.some((c) => c.id === id)); url(id)
  }, [url])

  const ask = useCallback(async (text: string) => {
    const t = text.trim(); if (t.length < 2 || live !== null) return
    setErr(''); setQ(''); setLive(''); setHistory(false)
    setMsgs((m) => [...m, { id: -Date.now(), role: 'user', content: t, mode: 'ai', notice: null, citations: [], proposals: [], feedback: null, created_at: new Date().toISOString() }])
    const ctl = new AbortController(); stop.current = ctl; let done = false
    const fail = (m: string) => { setErr(m); setQ((x) => x || t) }
    try {
      const r = await fetch('/api/brain/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat, q: t, task: now.task, lead: now.lead }), signal: ctl.signal })
      if (!r.ok || !r.body) { fail(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? 'Brain could not answer. Try again.'); setMsgs((m) => m.slice(0, -1)); return }
      const rd = r.body.getReader(); const dec = new TextDecoder(); let buf = '', full = ''
      for (;;) {
        const { value, done: over } = await rd.read(); if (over) break
        buf += dec.decode(value, { stream: true }); const lines = buf.split('\n'); buf = lines.pop() ?? ''
        for (const l of lines) {
          if (!l.trim()) continue
          const e = JSON.parse(l) as { t: string; chat?: string; text?: string; message?: Msg & string }
          if (e.chat) { setChat(e.chat); url(e.chat) }
          if (e.t === 'delta') { full += e.text; setLive(full) }
          if (e.t === 'done') { done = true; setMsgs((m) => [...m, e.message as Msg]) }
          if (e.t === 'error') { done = true; fail(String(e.message)) }
        }
      }
      if (!done) fail('The connection dropped. Your question is saved; ask again.')
    } catch { if (!ctl.signal.aborted) fail('No internet, or Brain did not answer. Try again.') }
    finally { setLive(null); void listChats().then(setChats); void brainStatus().then(setSt) }
  }, [chat, live, now, url])

  useEffect(() => { void brainStatus().then(setSt); if (chatId) void load(chatId); else void listChats().then(setChats); return () => stop.current?.abort() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (firstQ && !sent.current) { sent.current = true; void ask(firstQ) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs.length, live])
  const fresh = (f: Focus = {}) => { stop.current?.abort(); setChat(null); setMsgs([]); setLive(null); setErr(''); setNow(f); setReadOnly(false); setHistory(false); url(null); if (matchMedia('(pointer:fine)').matches) box.current?.focus() }
  const tips = now.task ? TASK : now.lead ? LEAD : START
  const Chats = <nav aria-label="My chats" className="min-h-0 flex-1 overflow-y-auto p-2">{chats.length ? <ul>{chats.map((c) => <li key={c.id}><button onClick={() => void load(c.id)} className={`w-full rounded-lg px-3 py-2.5 text-left text-sm hover:bg-tint/60 ${c.id === chat ? 'bg-tint' : ''}`}><span className="line-clamp-2 font-medium">{c.title}</span><span className="text-xs text-muted">{ago(c.updated_at)}</span></button></li>)}</ul> : <p className="p-3 text-sm text-muted">Your chats will be listed here. Only you and Admin can see them.</p>}</nav>

  return (
    <div className={page ? 'fixed inset-0 z-40 flex bg-surface lg:static lg:z-0 lg:h-[calc(100dvh-8.5rem)] lg:overflow-hidden lg:rounded-xl lg:border lg:border-line' : 'flex h-full'}>
      {page && <div className="hidden w-64 shrink-0 flex-col border-r border-line lg:flex"><div className="border-b border-line p-3"><button onClick={() => fresh()} className={button('secondary', 'sm') + ' w-full'}><MessageSquarePlus size={18} /> New chat</button></div>{Chats}</div>}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2 sm:px-3">
          {page && <Link href="/brain" aria-label="Back to Brain" className="flex size-11 items-center justify-center rounded-lg hover:bg-tint lg:hidden"><ChevronLeft size={22} /></Link>}
          <h1 className="mr-auto flex min-w-0 items-center gap-2 px-1 font-semibold"><Sparkles size={18} className="shrink-0 text-blue-text" /> Ask Brain{readOnly && <span className="truncate text-xs font-normal text-muted">Read only: another person’s chat</span>}</h1>
          <button onClick={() => setHistory(!history)} aria-pressed={history} aria-label="My chats" title="My chats" className={`flex size-11 items-center justify-center rounded-lg hover:bg-tint ${page ? 'lg:hidden' : ''}`}><History size={20} /></button>
          <button onClick={() => fresh()} aria-label="New chat" title="New chat" className={`flex size-11 items-center justify-center rounded-lg hover:bg-tint ${page ? 'lg:hidden' : ''}`}><MessageSquarePlus size={20} /></button>
          {!page && <><Link href={chat ? `/brain/chat?chat=${chat}` : '/brain/chat'} onClick={onClose} aria-label="Open full page" title="Open full page" className="flex size-11 items-center justify-center rounded-lg hover:bg-tint"><Maximize2 size={18} /></Link><button onClick={onClose} aria-label="Close Brain chat" className="flex size-11 items-center justify-center rounded-lg hover:bg-tint"><X size={20} /></button></>}
        </header>
        {history ? Chats : <>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <div className="mx-auto max-w-2xl space-y-4">
              {(now.task || now.lead) && <Link href={now.task ? `/tasks?task=${now.task}` : `/leads/${now.lead}`} className="flex min-h-11 items-center gap-2 rounded-lg bg-tint px-3 py-2 text-sm font-medium text-blue-text">{now.task ? <ListChecks size={18} className="shrink-0" /> : <Contact size={18} className="shrink-0" />}<span className="min-w-0 truncate">{now.label ? `About: ${now.label}` : now.task ? 'About this task' : 'About this lead'}</span></Link>}
              {st && !st.ai && !readOnly && <p className="rounded-lg bg-warn-bg p-3 text-sm text-warn">{st.why === 'monthly_cap' ? 'This month’s AI budget is used up. Brain shows search results until next month or until Admin raises the cap.' : st.why === 'off' ? 'Admin has switched AI answers off. Brain shows search results.' : 'AI answers are not connected yet. Brain shows matching pages for now.'}{st.admin && <> <Link href="/settings/brain-ai" className="font-semibold underline">Open Brain AI settings</Link></>}</p>}
              {loading ? <p className="flex items-center gap-2 text-muted"><LoaderCircle size={18} className="animate-spin" /> Loading chat…</p> : !msgs.length && live === null && (
                <div className="pt-4"><h2 className="text-xl font-bold tracking-tight">{now.task ? 'How can I help with this task?' : now.lead ? 'How can I help with this lead?' : 'What do you need?'}</h2>
                  <p className="mt-1 text-sm text-muted">Answers come from our Brain pages and the work you can see in the CRM, with sources you can open.</p>
                  <ul className="mt-4 space-y-2">{tips.map((s) => <li key={s}><button onClick={() => void ask(s)} className="min-h-12 w-full rounded-xl border border-line px-4 py-2.5 text-left font-medium hover:bg-tint/60">{s}</button></li>)}</ul></div>)}
              {msgs.map((m) => m.role === 'user' ? <div key={m.id} className="ml-8 w-fit max-w-full justify-self-end whitespace-pre-line break-words rounded-2xl rounded-br-md bg-blue px-4 py-2.5 text-on-blue sm:ml-auto sm:max-w-[80%]">{m.content}</div> : <Answer key={m.id} m={m} readOnly={readOnly} onNavigate={page ? undefined : onClose} onMsg={(x) => setMsgs((l) => l.map((y) => (y.id === x.id ? x : y)))} toast={toast} refresh={() => router.refresh()} />)}
              {live !== null && <div aria-live="polite" className="text-[15px]">{live ? <Markdown text={live.replace(/\s*\[[BTL]\d*(?:\s*,\s*[BTL]?\d*)*\]?/g, '')} /> : <p className="flex items-center gap-2 text-muted"><LoaderCircle size={18} className="animate-spin" /> Reading Brain…</p>}</div>}
              {err && <p role="alert" className="rounded-lg bg-bad-bg p-3 text-sm font-medium text-bad">{err}</p>}
              <div ref={end} />
            </div>
          </div>
          {!readOnly && <form onSubmit={(e) => { e.preventDefault(); void ask(q) }} className="shrink-0 border-t border-line bg-surface px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3">
            <div className="mx-auto flex max-w-2xl items-end gap-2">
              <textarea ref={box} value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} rows={Math.min(5, Math.max(1, q.split('\n').length, Math.ceil(q.length / 45)))} aria-label="Ask Brain" placeholder={now.task ? 'Ask about this task' : now.lead ? 'Ask about this lead' : 'Ask Brain'} enterKeyHint="send"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); void ask(q) } }} className="min-h-12 flex-1 resize-none rounded-[10px] border border-line bg-surface px-3.5 py-3 text-base focus:border-blue" />
              <button disabled={live !== null || q.trim().length < 2} aria-label="Send" className={button() + ' !size-12 !px-0'}><SendHorizontal size={20} /></button>
            </div>
            <p className="mx-auto mt-2 max-w-2xl text-xs text-muted">Check important facts. Admin can see chats for quality and cost.{st?.ai && st.left <= 10 ? ` ${st.left} AI messages left today.` : ''}</p>
          </form>}
        </>}
      </section>
    </div>
  )
}

const LABEL: Record<AiAction['type'], string> = { create_task: 'Create task', add_subtasks: 'Add subtasks', comment_task: 'Add comment to task', comment_lead: 'Add note to lead', set_status: 'Change status', save_to_brain: 'Save to Brain as draft' }
const STATUS = { todo: 'To do', in_progress: 'In progress', blocked: 'Blocked', completed: 'Done' }
function Answer({ m, readOnly, onNavigate, onMsg, toast, refresh }: { m: Msg; readOnly: boolean; onNavigate?: () => void; onMsg: (m: Msg) => void; toast: ReturnType<typeof useToast>; refresh: () => void }) {
  const [busy, go] = useTransition(); const [copied, setCopied] = useState(''); const [at, setAt] = useState(-1)
  const copy = async (t: string, k: string) => { try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(''), 2000) } catch { toast({ ok: false, message: 'Could not copy. Select the text and copy it by hand.' }) } }
  const msg = quote(m.content)
  const run = (i: number) => { setAt(i); go(async () => { const r = await runAiAction(m.id, i); toast(r); if (r?.ok) { onMsg({ ...m, proposals: m.proposals.map((p, j) => (j === i ? { ...p, done: true } : p)) }); refresh() } setAt(-1) }) }
  return (
    <article className="text-[15px]">
      {m.notice && <p className="mb-2 rounded-lg bg-warn-bg p-3 text-sm text-warn">{m.notice}</p>}
      <Markdown text={m.content} />
      {m.citations.length > 0 && <ul aria-label="Sources" className={`mt-3 ${m.mode === 'search' ? 'card divide-y divide-line' : 'flex flex-wrap gap-1.5'}`}>{m.citations.map((c, i) => { const Icon = ICON[c.kind]; return <li key={c.kind + c.id} className="min-w-0 max-w-full"><Link href={link(c)} onClick={onNavigate} className={m.mode === 'search' ? 'flex items-start gap-3 px-4 py-3 hover:bg-tint/60' : 'inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-tint px-3 py-1 text-sm font-medium text-blue-text'}><Icon size={16} className={`shrink-0 ${m.mode === 'search' ? 'mt-0.5 text-blue-text' : ''}`} /><span className="min-w-0"><span className={m.mode === 'search' ? 'block font-semibold' : 'block truncate'}>{m.mode === 'ai' ? `${i + 1}. ` : ''}{c.title}</span>{c.snippet && <span className="line-clamp-2 block text-sm text-muted">{c.snippet}</span>}</span></Link></li> })}</ul>}
      {m.proposals.length > 0 && <ul className="mt-3 space-y-2">{m.proposals.map((p, i) => (
        <li key={i} className="rounded-xl border border-line p-3">
          <p className="text-sm font-semibold">{LABEL[p.type]}{p.type === 'set_status' ? ` to ${STATUS[p.status]}` : ''}{p.target && <span className="font-normal text-muted"> · {p.target}</span>}</p>
          {'title' in p && <p className="mt-1 break-words font-medium">{p.title}</p>}
          {p.type === 'add_subtasks' ? <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm">{p.steps.map((s) => <li key={s}>{s}</li>)}</ol> : p.text && <p className="mt-1 line-clamp-6 whitespace-pre-line break-words text-sm text-ink/80">{p.text}</p>}
          {!readOnly && (p.done ? <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-ok"><Check size={16} /> Done</p> : <button disabled={busy} onClick={() => run(i)} className={button('primary', 'sm') + ' mt-2.5'}>{busy && at === i ? 'Working…' : p.type === 'set_status' ? `Set to ${STATUS[p.status]}` : p.type === 'save_to_brain' ? 'Save draft' : p.type === 'create_task' ? 'Create task' : p.type === 'add_subtasks' ? `Add ${p.steps.length} subtasks` : 'Add comment'}</button>)}
        </li>))}</ul>}
      <div className="mt-2 flex flex-wrap items-center gap-1 text-muted">
        {msg && <button onClick={() => void copy(msg, 'msg')} className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-blue-text hover:bg-tint">{copied === 'msg' ? <Check size={16} /> : <Copy size={16} />} {copied === 'msg' ? 'Copied' : 'Copy message'}</button>}
        <button onClick={() => void copy(plain(m.content), 'all')} className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium hover:bg-tint">{copied === 'all' ? <Check size={16} /> : <Copy size={16} />} <span className={msg ? 'max-sm:sr-only' : ''}>{copied === 'all' ? 'Copied' : 'Copy answer'}</span></button>
        {!readOnly && ([[1, ThumbsUp, 'Helpful'], [-1, ThumbsDown, 'Not helpful']] as const).map(([v, Icon, l]) => <button key={v} aria-label={l} title={l} aria-pressed={m.feedback === v} disabled={busy} onClick={() => go(async () => { const r = await rateAnswer(m.id, v); toast(r); if (r?.ok) onMsg({ ...m, feedback: v }) })} className={`flex size-10 items-center justify-center rounded-lg hover:bg-tint ${m.feedback === v ? 'text-blue-text' : ''}`}><Icon size={16} fill={m.feedback === v ? 'currentColor' : 'none'} /></button>)}
        {readOnly && m.feedback && <span className="text-sm">{m.feedback === 1 ? 'Marked helpful' : 'Marked not helpful'}</span>}
      </div>
    </article>
  )
}
