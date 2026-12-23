'use client'

import { Check, ChevronLeft, CircleAlert, Copy, ExternalLink, Pencil } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { showPhone } from '@/lib/format'
import { waDraftEvent } from '@/lib/lead-actions'
import type { Lead, Template } from '@/lib/leads'
import { fillReply, MAX_LINK, missing, recipient, replyLink, SENDER } from '@/lib/wa-reply'
import { Sheet, useToast } from './client'
import { button, inputClass } from './ui'

type Draft = { id: string; text: string; tpl: string; handed: boolean; opened: boolean; logged: boolean }
const blank = (): Draft => ({ id: crypto.randomUUID(), text: '', tpl: '', handed: false, opened: false, logged: false })

/** Prepare, hand over, record. Nothing here sends a message: the person taps Send inside WhatsApp. The draft stays on this device, like call notes. */
export function WaReply({ lead, templates, me, suggest, onClose, onEdit }: { lead: Lead; templates: Template[]; me: { id: string; name: string }; suggest?: string; onClose: () => void; onEdit?: () => void }) {
  const KEY = `crm-wa-draft-${me.id}-${lead.id}`; const toast = useToast(); const router = useRouter(); const box = useRef<HTMLTextAreaElement>(null)
  const [d, setD] = useState<Draft>(blank); const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const lock = useRef(false)
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s?.id) setD({ ...blank(), ...s }); else { const t = templates.find((x) => x.key === suggest); if (t) setD({ ...blank(), tpl: t.key, text: fillReply(t.key, t.body, lead, me.name) }) } } catch {} setReady(true); router.refresh() }, [KEY, router]) // eslint-disable-line react-hooks/exhaustive-deps -- refresh: use the lead's latest number
  useEffect(() => { if (!ready) return; try { d.text || d.handed ? localStorage.setItem(KEY, JSON.stringify(d)) : localStorage.removeItem(KEY) } catch {} }, [d, KEY, ready])
  const name = lead.full_name.replace('[Sample] ', ''), to = recipient(lead), gaps = missing(d.text)
  const link = to.ok ? replyLink(to.digits, d.text) : '', long = link.length > MAX_LINK
  const can = to.ok && Boolean(d.text.trim()) && !gaps.length
  const edit = (text: string) => setD((x) => ({ ...x, text }))

  // "Draft opened" is saved once per draft. If the phone switched to WhatsApp before it was saved, it is tried again on return.
  const logOpen = useCallback(async () => { try { const r = await waDraftEvent(lead.id, d.id, 'opened', d.tpl); if (r?.ok) setD((x) => (x.id === d.id ? { ...x, logged: true } : x)) } catch {} }, [lead.id, d.id, d.tpl])
  useEffect(() => {
    if (!ready || !d.opened || d.logged) return
    const back = () => { if (!document.hidden) void logOpen() }
    back(); document.addEventListener('visibilitychange', back); return () => document.removeEventListener('visibilitychange', back)
  }, [ready, d.opened, d.logged, logOpen])

  const pick = (t: Template) => { if (d.text.trim() && !confirm('Replace your draft with this template?')) return; setD((x) => ({ ...x, tpl: t.key, text: fillReply(t.key, t.body, lead, me.name) })) }
  const copy = async (text: string, what: string, reply = false) => {
    let ok = false
    try { await navigator.clipboard.writeText(text); ok = true } catch { if (reply && box.current) { box.current.focus(); box.current.select(); try { ok = document.execCommand('copy') } catch {} } }
    if (reply) { setD((x) => ({ ...x, handed: true })); setNote(ok ? '' : 'This browser did not allow copying. The message is selected: press and hold it (or Ctrl C) to copy.') }
    if (ok || !reply) toast({ ok, message: ok ? `${what} copied.` : `Could not copy. The number is ${text}.` })
  }
  const sent = async () => {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try {
      const r = await waDraftEvent(lead.id, d.id, 'sent', d.tpl)
      if (!r?.ok) { toast(r); return }
      try { localStorage.removeItem(KEY) } catch {}
      setReady(false); toast(r); onClose()
    } catch { toast({ ok: false, message: 'Not saved. Check your internet and tap again. It is recorded only once.' }) } finally { lock.current = false; setBusy(false) }
  }

  return (
    <Sheet title="Prepare WhatsApp reply" onClose={onClose}>
      <div className="space-y-4">
        <dl className="rounded-xl border border-line p-3 text-sm">
          <dt className="text-muted">To</dt>
          <dd className="break-words text-base font-semibold">{name}{to.ok && <span className="block text-lg tracking-tight">{showPhone(to.number)}</span>}</dd>
          {to.ok && lead.mobile !== to.number && <dd className="mt-1 text-warn">WhatsApp number. The mobile is {showPhone(lead.mobile)}.</dd>}
          <dt className="mt-2 border-t border-line pt-2 text-muted">Sending account: <b className="whitespace-nowrap text-ink">{showPhone(SENDER)}</b></dt>
        </dl>
        {!to.ok && <div role="alert" className="rounded-xl bg-bad-bg p-3 text-sm text-bad"><p className="font-medium">{to.why}</p>{onEdit ? <button onClick={onEdit} className={button('secondary', 'sm') + ' mt-2'}><Pencil size={16} /> Edit lead</button> : <Link href={`/leads/${lead.id}`} className={button('secondary', 'sm') + ' mt-2'}><Pencil size={16} /> Open lead</Link>}</div>}

        <div>
          <p className="mb-2 text-sm font-medium">Approved templates (optional)</p>
          <div className="scrollbar-none -mx-5 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">{templates.map((t) => <button key={t.key} type="button" aria-pressed={t.key === d.tpl} onClick={() => pick(t)} className={`min-h-11 shrink-0 rounded-full border px-3 text-sm font-medium ${t.key === d.tpl ? 'border-blue bg-blue text-on-blue' : 'border-line'}`}>{t.name}</button>)}</div>
        </div>
        <div>
          <label htmlFor="wa-reply-text" className="mb-1.5 block text-sm font-medium">Message</label>
          <textarea ref={box} id="wa-reply-text" value={d.text} onChange={(e) => edit(e.target.value)} rows={7} maxLength={4096} placeholder="Write the reply, or choose a template" className={inputClass + ' h-auto py-2'} />
          {gaps.length > 0 && <div role="alert" className="mt-2 rounded-xl bg-warn-bg p-3 text-sm text-warn"><p className="font-semibold">Complete these in the message first:</p><ul className="mt-1 list-disc pl-5">{gaps.map((g) => <li key={g.key}><b>{g.key}</b>: {g.help}</li>)}</ul></div>}
        </div>

        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            {can && !long
              ? <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => setD((x) => ({ ...x, handed: true, opened: true }))} className={button('primary') + ' sm:order-2'}><ExternalLink size={18} /> Open draft in WhatsApp</a>
              : <button disabled className={button('primary') + ' sm:order-2'}><ExternalLink size={18} /> Open draft in WhatsApp</button>}
            <button type="button" disabled={!d.text.trim() || gaps.length > 0} onClick={() => copy(d.text, 'Reply', true)} className={button('secondary')}><Copy size={18} /> Copy reply</button>
          </div>
          <p className="mt-2 text-sm text-muted">Review the recipient and account in WhatsApp, then tap Send when ready.</p>
          {note && <p role="alert" className="mt-2 text-sm font-medium text-warn">{note}</p>}
        </div>

        {to.ok && (long || d.handed) && (
          <div className="rounded-xl bg-tint p-3 text-sm">
            <p className="flex gap-2 font-semibold">{long && <CircleAlert size={18} className="shrink-0" />}{long ? 'This message is too long to open in WhatsApp safely.' : 'WhatsApp did not open, or the text is missing?'}</p>
            <p className="mt-1">Tap <b>Copy reply</b>, open WhatsApp yourself, find <b className="whitespace-nowrap">{showPhone(to.number)}</b> and paste.</p>
            <button type="button" onClick={() => copy(to.number, 'Number')} className={button('secondary', 'sm') + ' mt-2'}><Copy size={16} /> Copy number</button>
          </div>
        )}
        {d.handed && (
          <div className="rounded-xl border border-line p-3 text-sm">
            <p>{d.opened ? <><b>Draft opened.</b> Not recorded as sent.</> : <b>Not recorded as sent.</b>} After you tap Send in WhatsApp, record it here.</p>
            <button type="button" disabled={busy || !to.ok} onClick={sent} className={button('secondary') + ' mt-2 w-full'}><Check size={18} /> {busy ? 'Saving...' : 'Mark as sent manually'}</button>
          </div>
        )}
        <button type="button" onClick={onClose} className={button('ghost') + ' w-full'}><ChevronLeft size={18} /> Close, keep draft</button>
      </div>
    </Sheet>
  )
}
