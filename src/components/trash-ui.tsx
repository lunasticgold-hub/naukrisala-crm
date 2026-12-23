'use client'

import { LoaderCircle, RotateCcw, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { dateTime } from '@/lib/format'
import { deleteAllSamples, moveToTrash, purgeTrash, restoreTrash, trashPreview, type TrashItem, type TrashKind } from '@/lib/trash-actions'
import { Sheet, useToast } from './client'
import { button, Empty, inputClass, Pill, SamplePill } from './ui'

const WORD: Record<string, [string, string]> = { calls: ['call record', 'call records'], tasks: ['task', 'tasks'], notifications: ['notification', 'notifications'], subtasks: ['subtask', 'subtasks'], comments: ['comment', 'comments'], versions: ['saved version', 'saved versions'], leads: ['lead', 'leads'], brain_pages: ['Brain page', 'Brain pages'], daily_updates: ['daily update', 'daily updates'] }
const list = (c: Record<string, number>) => Object.entries(c).filter(([k, n]) => WORD[k] && n > 0).map(([k, n]) => `${n} ${WORD[k][n === 1 ? 0 : 1]}`)
const join = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const KIND: Record<TrashKind, string> = { lead: 'Lead', task: 'Task', brain_page: 'Brain page', daily_update: 'Daily update', notification: 'Notifications' }

/** Asks first, says exactly what goes along with it, then moves to Trash. */
export function DeleteSheet({ kind, ids, what, onClose, onDone }: { kind: TrashKind; ids: string[]; what: string; onClose: () => void; onDone: () => void }) {
  const [p, setP] = useState<Record<string, number> | null>(null); const [busy, go] = useTransition(); const toast = useToast()
  const key = ids.join()
  useEffect(() => { void trashPreview(kind, key.split(',')).then((x) => setP(x ?? {})) }, [kind, key])
  const parts = p ? list(p) : []
  return (
    <Sheet title={ids.length > 1 ? `Delete ${ids.length} ${kind === 'lead' ? 'leads' : 'items'}?` : 'Delete?'} onClose={onClose}>
      {!p ? <p className="flex items-center gap-2 py-3 text-muted"><LoaderCircle size={18} className="animate-spin" /> Checking linked records…</p> : p.blocked ? (
        <p className="text-sm">{ids.length > 1 ? `${p.blocked} of these ${p.blocked === 1 ? 'is' : 'are'} not in your team, so you cannot delete them. Unselect them or ask Admin.` : 'You cannot delete this. Ask your manager or Admin.'}</p>
      ) : (
        <>
          <p className="break-words font-medium">{what}</p>
          {parts.length > 0 && <p className="mt-3 rounded-lg bg-warn-bg p-3 text-sm font-medium text-warn">{kind === 'brain_page' ? `Its ${join(parts)} stay with it in Trash.` : `This also moves ${join(parts)} linked to ${ids.length > 1 ? 'them' : 'it'}.`}{p.open_tasks ? ` ${p.open_tasks} of these tasks ${p.open_tasks === 1 ? 'is' : 'are'} still open.` : ''}</p>}
          {(p.meetings > 0 || p.linked_tasks > 0) && <p className="mt-2 text-sm text-muted">{p.meetings > 0 ? `${p.meetings} meeting${p.meetings === 1 ? '' : 's'} will stay, without the lead link.` : `${p.linked_tasks} task${p.linked_tasks === 1 ? '' : 's'} will stay, without this page link.`}</p>}
          <p className="mt-3 text-sm text-muted">It goes to Trash. Everything can be restored for 30 days.</p>
        </>
      )}
      <div className="mt-5 grid grid-cols-2 gap-2">
        <button onClick={onClose} className={button('secondary')}>{p?.blocked ? 'Close' : 'Cancel'}</button>
        {!p?.blocked && <button disabled={busy || !p} onClick={() => go(async () => { const r = await moveToTrash(kind, ids); toast(r); if (r?.ok) onDone() })} className={button('danger')}><Trash2 size={18} /> {busy ? 'Deleting…' : 'Delete'}</button>}
      </div>
    </Sheet>
  )
}
export function DeleteButton({ kind, id, what, after, label = 'Delete', className = '' }: { kind: TrashKind; id: string; what: string; after?: string; label?: string; className?: string }) {
  const [ask, setAsk] = useState(false); const router = useRouter()
  return (
    <>
      <button type="button" onClick={() => setAsk(true)} className={button('danger', 'sm') + ' ' + className}><Trash2 size={16} /> {label}</button>
      {ask && <DeleteSheet kind={kind} ids={[id]} what={what} onClose={() => setAsk(false)} onDone={() => { setAsk(false); if (after) router.push(after); router.refresh() }} />}
    </>
  )
}

export function SampleCleanup({ counts }: { counts: Record<string, number> }) {
  const [ask, setAsk] = useState(false); const [done, setDone] = useState<string[] | null>(null); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  const order = ['notifications', 'leads', 'tasks', 'calls', 'brain_pages', 'daily_updates']
  const parts = list(Object.fromEntries(order.map((k) => [k, counts[k] ?? 0])))
  return (
    <section className="card p-5">
      <h2 className="text-lg font-semibold">Sample data</h2>
      {done && <p className="mt-2 rounded-lg bg-ok-bg p-3 text-sm font-medium text-ok">Deleted: {join(done)}. Real records were not touched.</p>}
      {parts.length ? <>
        <p className="mt-1 text-sm text-muted">Found in the CRM right now: {join(parts)}. Only records marked as sample are counted.</p>
        <button onClick={() => { setDone(null); setAsk(true) }} className={button('danger') + ' mt-4 w-full sm:w-auto'}><Trash2 size={18} /> Delete all sample data</button>
      </> : !done && <p className="mt-1 text-sm text-muted">No sample data left. The CRM holds only real records.</p>}
      {ask && <Sheet title="Delete all sample data?" onClose={() => setAsk(false)}>
        <p className="font-medium">{join(parts)} will be deleted.</p>
        <p className="mt-2 text-sm text-muted">Real leads, tasks and notifications are not touched. You can restore from Trash for 30 days.</p>
        <div className="mt-5 grid grid-cols-2 gap-2"><button onClick={() => setAsk(false)} className={button('secondary')}>Cancel</button>
          <button disabled={busy} onClick={() => go(async () => { const r = await deleteAllSamples(); setAsk(false); if (r?.ok) { setDone(parts); router.refresh() } else toast(r) })} className={button('danger')}>{busy ? 'Deleting…' : 'Delete all'}</button></div>
      </Sheet>}
    </section>
  )
}

export function Trash({ items, admin }: { items: TrashItem[]; admin: boolean }) {
  const [sel, setSel] = useState<string[]>([]); const [kind, setKind] = useState(''); const [purge, setPurge] = useState<string[] | null | false>(false); const [word, setWord] = useState('')
  const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  const shown = items.filter((i) => !kind || i.kind === kind)
  const act = (fn: () => Promise<{ ok: boolean; message: string } | null>) => go(async () => { const r = await fn(); toast(r); if (r?.ok) { setSel([]); setPurge(false); setWord('') } router.refresh() })
  const daysLeft = (d: string) => Math.max(0, Math.ceil((new Date(d).getTime() - Date.now()) / 864e5))
  return (
    <section aria-label="Trash">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">Trash {items.length > 0 && <span className="text-sm font-normal text-muted">{items.length}</span>}</h2>
        {items.length > 0 && <select aria-label="Show" value={kind} onChange={(e) => { setKind(e.target.value); setSel([]) }} className="h-10 rounded-full border border-line bg-surface px-3 text-sm font-medium"><option value="">Everything</option>{(Object.keys(KIND) as TrashKind[]).filter((k) => items.some((i) => i.kind === k)).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select>}
        {admin && items.length > 0 && <button onClick={() => setPurge(null)} className={button('ghost', 'sm')}>Empty Trash</button>}
      </div>
      {!shown.length ? <Empty icon={<Trash2 size={24} />} title="Trash is empty" text="Deleted leads, tasks, Brain pages, updates and notifications wait here for 30 days." /> : (
        <>
          {sel.length > 0 && <div className="sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-ink p-2 pl-4 text-bg"><span className="mr-auto text-sm font-semibold">{sel.length} selected</span>
            <button disabled={busy} onClick={() => act(() => restoreTrash(sel))} className="flex h-10 items-center gap-1.5 rounded-lg bg-surface px-3 text-sm font-semibold text-ink"><RotateCcw size={16} /> Restore</button>
            {admin && <button onClick={() => setPurge(sel)} className="flex h-10 items-center gap-1.5 rounded-lg bg-surface px-3 text-sm font-semibold text-bad"><Trash2 size={16} /> Delete for good</button>}</div>}
          <ul className="card divide-y divide-line">{shown.map((i) => { const parts = i.kind === 'notification' ? [] : list(i.counts); const left = daysLeft(i.expires_at); return (
            <li key={i.id} className="flex items-start gap-3 p-3.5">
              <input type="checkbox" aria-label={`Select ${i.title}`} checked={sel.includes(i.id)} onChange={(e) => setSel(e.target.checked ? [...sel, i.id] : sel.filter((x) => x !== i.id))} className="mt-1 size-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">{i.title.replace('[Sample] ', '')} {i.is_sample && <SamplePill />}</p>
                <p className="mt-0.5 text-sm text-muted">{KIND[i.kind]}{parts.length ? ` with ${join(parts)}` : ''}{i.owner_name && i.kind !== 'notification' && i.kind !== 'daily_update' ? ` · ${i.owner_name}` : ''}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">Deleted by {i.mine ? 'you' : i.deleted_by_name}, {dateTime(i.deleted_at)} <Pill tone={left <= 3 ? 'red' : 'grey'}>{left} day{left === 1 ? '' : 's'} left</Pill></p>
              </div>
              <button disabled={busy} onClick={() => act(() => restoreTrash([i.id]))} className={button('secondary', 'sm')}><RotateCcw size={16} /><span className="max-sm:sr-only">Restore</span></button>
            </li>) })}</ul>
        </>
      )}
      {purge !== false && <Sheet title="Delete for good?" onClose={() => { setPurge(false); setWord('') }}>
        <p className="text-sm">{purge ? `${purge.length} item${purge.length === 1 ? '' : 's'}` : `Everything in Trash (${items.length})`} will be removed forever, with all linked records. This cannot be undone.</p>
        <label className="mt-4 block text-sm font-medium">Type DELETE to confirm<input value={word} onChange={(e) => setWord(e.target.value)} autoCapitalize="characters" autoComplete="off" className={inputClass + ' mt-1.5'} /></label>
        <button disabled={busy || word !== 'DELETE'} onClick={() => act(() => purgeTrash(purge || null, word))} className={button('danger') + ' mt-4 w-full'}>{busy ? 'Deleting…' : 'Delete for good'}</button>
      </Sheet>}
    </section>
  )
}
