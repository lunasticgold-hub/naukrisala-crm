'use client'

import { CloudOff, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useOutbox } from '@/lib/outbox'
import { Sheet } from './client'
import { button } from './ui'

export function OutboxPill() {
  const { items, remove, sync } = useOutbox(); const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false)
  if (!items.length) return null
  const bad = items.filter((x) => x.conflict).length
  return (
    <>
      <button onClick={() => setOpen(true)} className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${bad ? 'bg-bad-bg text-bad' : 'bg-warn-bg text-warn'}`}>
        <CloudOff size={15} aria-hidden />{bad ? `${bad} need attention` : `${items.length} waiting to sync`}
      </button>
      {open && <Sheet title="Saved on this phone" onClose={() => setOpen(false)}>
        <p className="mb-3 text-sm text-muted">These were made without internet. They are sent automatically when you are back online. Nothing is thrown away without you.</p>
        <ul className="mb-4 divide-y divide-line rounded-xl border border-line">{items.map((x) => (
          <li key={x.id} className="flex items-start gap-2 p-3"><span className="min-w-0 flex-1"><span className="block font-medium">{x.label}</span><span className="block text-xs text-muted">{new Date(x.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            {x.conflict && <span className="block text-sm text-bad">Not saved: {x.conflict}</span>}</span>
            {x.conflict && <button onClick={() => remove(x.id)} className={button('ghost', 'sm')}>Remove</button>}</li>))}</ul>
        <button disabled={busy || !navigator.onLine} onClick={() => { setBusy(true); void sync().finally(() => setBusy(false)) }} className={button() + ' w-full'}><RefreshCw size={18} /> {navigator.onLine ? (busy ? 'Sending…' : 'Send now') : 'Still offline'}</button>
      </Sheet>}
    </>
  )
}
