'use client'

import { useCallback, useEffect, useState } from 'react'
import { createLeadOnce } from './free-actions'
import { submitUpdate } from './team-actions'

// Offline queue on this phone. Leads and daily updates made without internet wait here and are sent when online again.
// Each lead carries its own key, so a retry can never create it twice. Conflicts (e.g. number already a lead) are kept and shown.
export type OutItem = { id: string; kind: 'lead' | 'update'; label: string; payload: Record<string, string>; at: number; conflict?: string }
const KEY = 'crm-outbox'
const read = (): OutItem[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } }
const write = (x: OutItem[]) => { try { localStorage.setItem(KEY, JSON.stringify(x)) } catch { /* storage full */ } window.dispatchEvent(new Event('crm-outbox')) }
export function enqueue(kind: OutItem['kind'], payload: Record<string, string>, label: string) {
  write([...read(), { id: crypto.randomUUID(), kind, payload, label, at: Date.now() }])
}
export const offline = () => typeof navigator !== 'undefined' && !navigator.onLine
let syncing = false
export async function syncOutbox(): Promise<{ sent: number; left: number }> {
  if (syncing || offline()) return { sent: 0, left: read().length }
  syncing = true; let sent = 0
  try {
    for (const it of read().filter((x) => !x.conflict)) {
      try {
        const r = it.kind === 'lead' ? await createLeadOnce(it.payload, it.id) : await submitUpdate(it.payload)
        if (r?.ok) { write(read().filter((x) => x.id !== it.id)); sent++ }
        else write(read().map((x) => (x.id === it.id ? { ...x, conflict: r?.message ?? 'Could not save' } : x)))
      } catch { break } // still offline or server unreachable: try again later
    }
  } finally { syncing = false }
  return { sent, left: read().length }
}
export function useOutbox() {
  const [items, setItems] = useState<OutItem[]>([])
  const refresh = useCallback(() => setItems(read()), [])
  useEffect(() => {
    refresh()
    const go = () => { void syncOutbox().then(refresh) }
    window.addEventListener('crm-outbox', refresh); window.addEventListener('online', go)
    const t = setInterval(go, 30_000); go()
    return () => { window.removeEventListener('crm-outbox', refresh); window.removeEventListener('online', go); clearInterval(t) }
  }, [refresh])
  return { items, remove: (id: string) => write(read().filter((x) => x.id !== id)), sync: () => syncOutbox().then(refresh) }
}
