'use client'

import { Check, CheckCheck, ChevronLeft, CircleAlert, Clock3, MessageCircle, SendHorizontal, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { ago, shortWhen } from '@/lib/leads'
import { showPhone } from '@/lib/format'
import { waDone, waReply, waThread, waThreads, type WaMsg, type WaThread } from '@/lib/wa-actions'
import { useBrain } from './brain-chat'
import { useToast } from './client'
import { Avatar, button, Empty, inputClass } from './ui'

/** Runs now and then every few seconds, only while the screen is open and visible. */
function usePoll(fn: () => Promise<void>, ms: number) {
  useEffect(() => {
    let on = true
    const run = () => { if (on && !document.hidden) void fn().catch(() => {}) }
    run(); const t = setInterval(run, ms); document.addEventListener('visibilitychange', run)
    return () => { on = false; clearInterval(t); document.removeEventListener('visibilitychange', run) }
  }, [fn, ms])
}
const Tick = ({ m }: { m: WaMsg }) => m.status === 'failed' ? <CircleAlert size={14} aria-label="Failed" /> : m.status === 'queued' || m.status === 'sending' ? <Clock3 size={14} aria-label="Sending" /> : m.status === 'sent' ? <Check size={14} aria-label="Sent" /> : <CheckCheck size={14} aria-label={m.status === 'read' ? 'Read' : 'Delivered'} className={m.status === 'read' ? 'text-[#7fd4ff]' : ''} />

export function WaChat({ mobile, name, leadId, className = '', onBack, onChange }: { mobile: string; name: string; leadId: string | null; className?: string; onBack?: () => void; onChange?: () => void }) {
  const [d, setD] = useState<{ msgs: WaMsg[]; connected: boolean } | null>(null)
  const [text, setText] = useState(''); const [busy, go] = useTransition(); const toast = useToast(); const brain = useBrain(); const end = useRef<HTMLDivElement>(null)
  const load = useCallback(async () => setD(await waThread(mobile)), [mobile]); usePoll(load, 8000)
  const count = d?.msgs.length ?? 0
  useEffect(() => { const box = end.current?.parentElement; if (box) box.scrollTop = box.scrollHeight }, [count])
  const lastIn = d?.msgs.filter((m) => m.direction === 'in').at(-1)
  const open = lastIn && Date.now() - new Date(lastIn.created_at).getTime() < 864e5
  const send = () => go(async () => { const r = await waReply(mobile, text); if (r.ok) setText(''); else toast(r); await load(); onChange?.() })
  return (
    <section aria-label={`WhatsApp chat with ${name}`} className={`flex min-w-0 flex-col ${className}`}>
      <header className="flex items-center gap-2 border-b border-line p-3">
        {onBack && <button onClick={onBack} aria-label="Back to chats" className="flex size-11 items-center justify-center rounded-lg hover:bg-tint lg:hidden"><ChevronLeft size={20} /></button>}
        <div className="mr-auto min-w-0"><p className="truncate font-semibold">{onBack && leadId ? <Link href={`/leads/${leadId}`} className="text-blue-text hover:underline">{name}</Link> : name}</p><p className="text-xs text-muted">{showPhone(mobile)}</p></div>
        {leadId && <button onClick={() => brain({ lead: leadId, label: name })} className={button('ghost', 'sm')}><Sparkles size={16} /> <span className="max-sm:sr-only">Ask Brain</span></button>}
        {d?.msgs.some((m) => m.direction === 'in' && !m.done) && <button disabled={busy} onClick={() => go(async () => { toast(await waDone(mobile)); await load(); onChange?.() })} className={button('secondary', 'sm')}><Check size={16} /> Done</button>}
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-bg p-3">
        {!d ? <p className="p-4 text-center text-sm text-muted">Loading…</p> : !count && <p className="p-4 text-center text-sm text-muted">No WhatsApp messages with this lead in the CRM yet.</p>}
        {d?.msgs.map((m) => (
          <div key={m.id} className={`flex ${m.direction === 'out' ? 'justify-end' : ''}`}>
            <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.direction === 'out' ? 'bg-blue text-on-blue' : 'bg-surface shadow-card'}`}>
              <p className="whitespace-pre-wrap break-words">{m.body}</p>
              <p className="mt-1 flex items-center justify-end gap-1 text-[11px] opacity-80">{m.sender_name && `${m.sender_name} · `}{shortWhen(m.created_at)}{m.direction === 'out' && <Tick m={m} />}</p>
              {m.status === 'failed' && <p className="mt-1 text-xs font-semibold">Not sent: {m.error}</p>}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {d && (d.connected && open ? (
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send() }} className="flex items-end gap-2 border-t border-line p-3">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4000} aria-label="Reply on WhatsApp" placeholder="Reply on WhatsApp" className={inputClass + ' h-auto resize-none py-2'} />
          <button disabled={busy || !text.trim()} aria-label="Send reply" className={button('primary') + ' shrink-0'}><SendHorizontal size={20} /></button>
        </form>
      ) : <p className="border-t border-line p-3 text-sm text-muted">{!d.connected ? 'Replies from the CRM start when Admin connects the WhatsApp number.' : count ? 'More than 24 hours since their last message. WhatsApp allows a reply here only after they write again. You can call them.' : 'You can reply here after they write to us on WhatsApp.'}</p>)}
    </section>
  )
}

export function WaInbox({ first, connected, admin, start, people }: { first: WaThread[]; connected: boolean; admin: boolean; start: string | null; people: Record<string, string> }) {
  const router = useRouter(); const [list, setList] = useState(first); const [at, setAt] = useState<string | null>(start); const [f, setF] = useState<'all' | 'waiting'>('all')
  const load = useCallback(async () => setList(await waThreads()), []); usePoll(load, 12000)
  const cur = list.find((t) => t.mobile === at); const shown = list.filter((t) => f === 'all' || t.waiting)
  if (!list.length) return <Empty icon={<MessageCircle size={28} />} title="No WhatsApp chats yet" text={connected ? 'When someone writes to the NaukriSala number, the chat appears here and the person is added to Leads.' : admin ? 'Connect the number first. After that, every new message appears here and becomes a lead.' : 'Admin has not connected the WhatsApp number yet.'} action={!connected && admin ? { href: '/settings/whatsapp', label: 'Connect WhatsApp' } : undefined} />
  return (
    <div className="card grid h-[calc(100dvh-15rem)] min-h-[460px] overflow-hidden lg:grid-cols-[340px_1fr]">
      <div className={`flex min-h-0 min-w-0 flex-col border-line lg:border-r ${cur ? 'max-lg:hidden' : ''}`}>
        <div className="flex gap-2 border-b border-line p-3">{([['all', 'All'], ['waiting', `Waiting for reply ${list.filter((t) => t.waiting).length}`]] as const).map(([k, l]) => <button key={k} aria-pressed={f === k} onClick={() => setF(k)} className={`h-10 rounded-full px-3 text-sm font-medium ${f === k ? 'bg-ink text-bg' : 'bg-tint text-ink'}`}>{l}</button>)}</div>
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
          {shown.map((t) => (
            <li key={t.mobile}><button onClick={() => { setAt(t.mobile); history.replaceState(null, '', '/whatsapp?chat=' + t.mobile.slice(1)) }} aria-current={t.mobile === at || undefined} className={`flex min-h-16 w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-tint/60 ${t.mobile === at ? 'bg-tint' : ''}`}>
              <Avatar name={t.name} size={40} />
              <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className="truncate font-semibold">{t.name}</span><span className="ml-auto shrink-0 text-xs text-muted">{ago(t.last_at)}</span></span>
                <span className="block truncate text-sm text-muted">{t.last_direction === 'out' && 'You: '}{t.last_body}</span>
                <span className="block truncate text-xs text-muted">{t.owner_id ? people[t.owner_id] ?? 'Assigned' : 'Unassigned'}{t.course && ` · ${t.course}`}</span></span>
              {t.waiting && <span className="size-2.5 shrink-0 rounded-full bg-ok"><span className="sr-only">Waiting for reply</span></span>}
            </button></li>
          ))}
          {!shown.length && <li className="p-5 text-center text-sm text-muted">Every chat has a reply.</li>}
        </ul>
      </div>
      {cur ? <WaChat key={cur.mobile} mobile={cur.mobile} name={cur.name} leadId={cur.lead_id} className="min-h-0" onBack={() => { setAt(null); history.replaceState(null, '', '/whatsapp') }} onChange={() => { void load(); router.refresh() }} /> : <p className="hidden items-center justify-center text-muted lg:flex">Choose a chat</p>}
    </div>
  )
}
