'use client'

import { Info } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { removeNoteTaker } from '@/lib/meeting-actions'
import { BOT, type Meeting } from '@/lib/meetings'
import { Sheet, useToast } from './client'
import { button, inputClass } from './ui'

/** While the note taker is switched off, “Will join” would not be true. */
export function BotChip({ m, on }: { m: Pick<Meeting, 'bot_status' | 'partial_at'>; on: boolean }) {
  const b = !on && ['will_join', 'not_connected'].includes(m.bot_status) ? BOT.manual : BOT[m.bot_status] ?? BOT.manual
  return <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${b.cls}`}>{m.bot_status === 'recording' && <span className="size-2 animate-pulse rounded-full bg-red-600" aria-hidden />}{b.label}</span>
}

export function NotConnected({ admin }: { admin: boolean }) {
  return (
    <div className="mb-4 flex gap-3 rounded-xl border border-amber-300 bg-warn-bg p-3 text-sm text-warn">
      <Info size={18} className="mt-0.5 shrink-0" aria-hidden />
      <p><b>The free AI is not connected yet,</b> so what was said cannot be turned into notes. You can still add meetings, write notes and add action items for review.{admin && <> <Link href="/settings/brain-ai" className="font-semibold underline">Connect it in Brain AI</Link></>}</p>
    </div>
  )
}

export function RemoveSheet({ m, admin, onClose }: { m: Meeting; admin: boolean; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const live = Boolean(BOT[m.bot_status]?.live)
  const [scope, setScope] = useState<'this' | 'series' | 'all'>('this'); const [keep, setKeep] = useState(true); const [reason, setReason] = useState('')
  const opts: [typeof scope, string, string][] = [
    ['this', live ? 'Remove from this meeting only' : 'Skip this meeting only', live ? 'It leaves the meeting within a few seconds.' : 'It will not join this meeting.'],
    ...(m.series_key ? [['series', 'This and all future meetings in this series', 'Future repeats of this meeting will not get the note taker.'] as [typeof scope, string, string]] : []),
    ...(admin ? [['all', 'Pause note taker for all meetings', 'Off everywhere until you turn it back on in Settings.'] as [typeof scope, string, string]] : []),
  ]
  return (
    <Sheet title={live ? 'Remove note taker' : 'Skip note taker'} onClose={onClose}>
      <p className="mb-3 font-medium">{m.title}</p>
      <fieldset className="mb-4 space-y-2"><legend className="sr-only">What to remove</legend>
        {opts.map(([k, l, d]) => (
          <label key={k} className={`flex min-h-14 cursor-pointer gap-3 rounded-xl border p-3 ${scope === k ? 'border-blue bg-tint' : 'border-line'}`}>
            <input type="radio" name="scope" checked={scope === k} onChange={() => setScope(k)} className="mt-1 size-5" /><span><span className="block font-semibold">{l}</span><span className="block text-sm text-muted">{d}</span></span>
          </label>
        ))}
      </fieldset>
      {live && (
        <fieldset className="mb-4"><legend className="mb-2 text-sm font-semibold">What happens to the words written so far?</legend>
          <div className="grid grid-cols-2 gap-2">{([[true, 'Keep notes up to now'], [false, 'Throw them away']] as const).map(([k, l]) => (
            <button type="button" key={l} onClick={() => setKeep(k)} aria-pressed={keep === k} className={`min-h-12 rounded-xl border px-3 text-sm font-semibold ${keep === k ? (k ? 'border-blue bg-tint text-blue-text' : 'border-bad bg-bad-bg text-bad') : 'border-line'}`}>{l}</button>))}</div>
        </fieldset>
      )}
      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" aria-label="Reason (optional)" className={inputClass + ' mb-4'} />
      <button disabled={busy} onClick={() => go(async () => { const r = await removeNoteTaker(m.id, scope, keep, reason); toast(r); if (r?.ok) { onClose(); router.refresh() } })} className={button('danger') + ' w-full'}>{busy ? 'Saving…' : live ? 'Remove note taker' : 'Skip note taker'}</button>
      <p className="mt-2 text-center text-xs text-muted">Approved tasks and emails already sent are never deleted. You can add the note taker back anytime.</p>
    </Sheet>
  )
}
