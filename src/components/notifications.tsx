'use client'

import { Bell, CheckCheck, CheckCircle2, Clapperboard, ClipboardCheck, Contact, ListChecks, Sun, Trash2, TriangleAlert, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { markRead } from '@/lib/lead-actions'
import { ago } from '@/lib/leads'
import { deleteNotifications } from '@/lib/trash-actions'
import { Sheet, useToast } from './client'
import { button, Empty, PageHead } from './ui'

type N = { id: number; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }
const ICON: Record<string, typeof Bell> = { review: ClipboardCheck, review_result: ClipboardCheck, task: ListChecks, proof: ListChecks, blocked: TriangleAlert, escalation: TriangleAlert, ai_cap: TriangleAlert, lead: Contact, digest: Sun, content: Clapperboard }

export function Notifications({ items: server, total }: { items: N[]; total: number }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [gone, setGone] = useState<number[]>([]); const [sel, setSel] = useState<number[]>([]); const [picking, setPicking] = useState(false); const [clearing, setClearing] = useState(false)
  const items = server.filter((n) => !gone.includes(n.id))
  const unread = items.filter((n) => !n.read_at).length
  const stop = () => { setPicking(false); setSel([]) }
  const remove = (ids: number[]) => { setGone((g) => [...g, ...ids]); stop(); go(async () => { const r = await deleteNotifications(ids); toast(r); if (!r?.ok) setGone((g) => g.filter((x) => !ids.includes(x))); router.refresh() }) }
  const read = (ids?: number[]) => { stop(); go(async () => { toast(await markRead(ids)); router.refresh() }) }
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title="Notifications" sub={items.length ? (unread ? `${unread} new` : 'All read') : undefined}>
        {items.length > 0 && !picking && <>
          {unread > 0 && <button disabled={busy} onClick={() => read()} className={button('secondary', 'sm')}><CheckCheck size={18} /> Mark all read</button>}
          <button onClick={() => setPicking(true)} className={button('secondary', 'sm')}><CheckCircle2 size={18} /> Select</button>
          <button disabled={busy} onClick={() => setClearing(true)} className={button('danger', 'sm')}><Trash2 size={18} /> Clear all</button>
        </>}
      </PageHead>
      {picking && items.length > 0 && (
        <div className="sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-ink p-2 pl-4 text-bg">
          <label className="mr-auto flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={sel.length === items.length} onChange={(e) => setSel(e.target.checked ? items.map((n) => n.id) : [])} className="size-5" /> {sel.length ? `${sel.length} selected` : 'Select all'}</label>
          <button disabled={!sel.length || busy} onClick={() => read(sel)} className="h-10 rounded-lg bg-surface px-3 text-sm font-semibold text-ink disabled:opacity-50">Mark read</button>
          <button disabled={!sel.length || busy} onClick={() => remove(sel)} className="h-10 rounded-lg bg-surface px-3 text-sm font-semibold text-bad disabled:opacity-50">Delete</button>
          <button onClick={stop} aria-label="Stop selecting" className="flex size-10 items-center justify-center"><X size={18} /></button>
        </div>
      )}
      {!items.length ? <Empty icon={<Bell size={24} />} title="No notifications" text="You are all caught up." /> : (
        <>
          <ul className="card divide-y divide-line overflow-hidden">{items.map((n) => (
            <Row key={n.id} n={n} picking={picking} on={sel.includes(n.id)} onToggle={() => toggle(n.id)} onHold={() => { setPicking(true); setSel((s) => [...new Set([...s, n.id])]) }} onDelete={() => remove([n.id])}
              onOpen={() => { if (!n.read_at) void markRead([n.id]); if (n.link) router.push(n.link) }} />))}</ul>
          <p className="mt-3 text-center text-xs text-muted sm:hidden">Swipe left to delete. Press and hold to select.</p>
          {total > items.length && <p className="mt-3 text-center text-sm text-muted">Showing the newest {items.length} of {total}.</p>}
        </>
      )}
      {clearing && <Sheet title="Clear all notifications?" onClose={() => setClearing(false)}>
        <p className="text-sm">All {total} of your notifications move to Trash. You can restore them for 30 days. Tasks and leads are not touched.</p>
        <div className="mt-5 grid grid-cols-2 gap-2"><button onClick={() => setClearing(false)} className={button('secondary')}>Cancel</button><button disabled={busy} onClick={() => go(async () => { const r = await deleteNotifications(); setClearing(false); toast(r); if (r?.ok) setGone(server.map((n) => n.id)); router.refresh() })} className={button('danger')}>Clear all</button></div>
      </Sheet>}
    </div>
  )
}

function Row({ n, picking, on, onToggle, onHold, onDelete, onOpen }: { n: N; picking: boolean; on: boolean; onToggle: () => void; onHold: () => void; onDelete: () => void; onOpen: () => void }) {
  const [dx, setDx] = useState(0); const from = useRef<{ x: number; y: number } | null>(null); const hold = useRef<ReturnType<typeof setTimeout>>(undefined); const moved = useRef(false)
  const Icon = ICON[n.kind] ?? Bell
  const end = () => { clearTimeout(hold.current); from.current = null; if (dx < -110) onDelete(); setDx(0) }
  return (
    <li className="relative bg-bad">
      <span aria-hidden className="absolute inset-y-0 right-5 flex items-center gap-1.5 text-sm font-semibold text-white"><Trash2 size={18} /> Delete</span>
      <div style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: 'pan-y' }} className={`relative flex items-start bg-surface ${from.current ? '' : 'transition-transform'}`}
        onTouchStart={(e) => { const t = e.touches[0]; from.current = { x: t.clientX, y: t.clientY }; moved.current = false; clearTimeout(hold.current); hold.current = setTimeout(() => { moved.current = true; onHold() }, 550) }}
        onTouchMove={(e) => { if (!from.current) return; const t = e.touches[0], x = t.clientX - from.current.x; if (Math.abs(x) > 8 || Math.abs(t.clientY - from.current.y) > 8) { clearTimeout(hold.current); moved.current = true } if (!picking && x < -8 && Math.abs(x) > Math.abs(t.clientY - from.current.y)) setDx(Math.max(-180, x)) }}
        onTouchEnd={end} onTouchCancel={() => { clearTimeout(hold.current); from.current = null; setDx(0) }}>
        {picking && <label className="flex min-h-16 items-center self-stretch pl-4"><input type="checkbox" aria-label={`Select: ${n.title}`} checked={on} onChange={onToggle} className="size-5" /></label>}
        <button type="button" onClick={() => { if (moved.current) { moved.current = false; return } if (picking) onToggle(); else onOpen() }} className={`flex min-w-0 flex-1 select-none gap-3 p-4 text-left hover:bg-tint/60 ${n.read_at ? '' : 'bg-tint/40'}`}>
          <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${n.kind === 'review' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-200' : 'bg-tint text-blue-text'}`}><Icon size={20} /></span>
          <span className="min-w-0 flex-1"><span className={`block break-words ${n.read_at ? '' : 'font-semibold'}`}>{n.title}</span>{n.body && <span className="block break-words text-sm text-muted">{n.body}</span>}<span className="text-xs text-muted">{ago(n.created_at)}</span></span>
          {!n.read_at && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-blue" aria-label="New" />}
        </button>
        {!picking && <button type="button" onClick={onDelete} aria-label={`Delete: ${n.title}`} title="Delete" className="m-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-bad-bg hover:text-bad max-sm:hidden"><Trash2 size={18} /></button>}
      </div>
    </li>
  )
}
