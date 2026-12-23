'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { assignContent, saveBrief } from '@/lib/content-actions'
import { FORMATS, PLATFORMS, PRIORITY, similar, type Format, type Item } from '@/lib/content'
import { isoToIst, istToIso } from '@/lib/leads'
import { Sheet, useToast } from './client'
import { FormatIcon } from './content-bits'
import { button, Field, inputClass } from './ui'

export type Maker = { id: string; full_name: string; social: boolean }
const area = inputClass + ' h-auto py-2.5'
/** Assign a topic, or change its brief. Only the essentials are open; the rest is one tap away. */
export function AssignSheet({ makers, courses, items, item, onClose }: { makers: Maker[]; courses: string[]; items: Pick<Item, 'id' | 'title' | 'hook' | 'status' | 'created_at'>[]; item?: Item; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [id] = useState(() => item?.id ?? crypto.randomUUID()); const [bad, setBad] = useState<{ field?: string; message: string } | null>(null)
  const start = () => { const d = new Date(Date.now() + 330 * 60000 + 2 * 864e5); return d.toISOString().slice(0, 10) + 'T18:00' }
  const [v, setV] = useState({ title: item?.title ?? '', format: (item?.format ?? 'reel') as string, platform: item?.platform ?? 'Instagram', audience: item?.audience ?? '', takeaway: item?.takeaway ?? '', angle: item?.angle ?? '', cta: item?.cta ?? '', links: (item?.links ?? []).join('\n'), course: item?.course ?? '', campaign: item?.campaign ?? '',
    priority: item?.priority ?? 'normal', due_at: item ? isoToIst(item.due_at) : start(), publish_at: item?.publish_at ? isoToIst(item.publish_at) : '', owner_id: item?.owner_id ?? makers[0]?.id ?? '' })
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => { setV({ ...v, [k]: e.target.value }); setBad(null) }
  const er = (k: string) => (bad?.field === k ? bad.message : undefined)
  const same = similar(v.title, items, item?.id)
  const save = () => go(async () => {
    const p = { ...v, id, links: v.links.split('\n').map((x) => x.trim()).filter(Boolean), due_at: istToIso(v.due_at), publish_at: istToIso(v.publish_at) }
    const r = item ? await saveBrief(item.id, p) : await assignContent(p)
    if (!r?.ok) { setBad({ field: r?.field, message: r?.message ?? 'Could not save.' }); return }
    toast(r); onClose(); router.refresh()
  })
  return (
    <Sheet title={item ? 'Edit brief' : 'Assign content'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save() }} className="space-y-4">
        <fieldset disabled={Boolean(item && item.current_version > 0)}><legend className="mb-1.5 text-sm font-medium">Type</legend>
          <div className="grid grid-cols-4 gap-2">{(Object.keys(FORMATS) as Format[]).map((f) => <button type="button" key={f} onClick={() => setV({ ...v, format: f })} aria-pressed={v.format === f} className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-1 text-xs font-semibold disabled:opacity-60 ${v.format === f ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}><FormatIcon f={f} /> {FORMATS[f]}</button>)}</div></fieldset>
        <Field label="Topic" error={er('title')}><input data-focus value={v.title} onChange={set('title')} maxLength={160} placeholder="Example: CDD vs EDD in one minute" className={inputClass} /></Field>
        {same.length > 0 && <div className="rounded-lg bg-warn-bg p-3 text-sm text-warn"><b>Similar topics already exist:</b><ul className="mt-1 list-disc pl-5">{same.map((s) => <li key={s.id}><a href={`/content/${s.id}`} target="_blank" rel="noreferrer" className="underline">{s.title}</a></li>)}</ul></div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Platform" error={er('platform')}><select value={v.platform} onChange={set('platform')} className={inputClass}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="Made by" error={er('owner_id')}><select value={v.owner_id} onChange={set('owner_id')} className={inputClass}>{makers.map((m) => <option key={m.id} value={m.id}>{m.full_name}{m.social ? '' : ' (other team)'}</option>)}</select></Field>
        </div>
        <Field label="Deadline to submit (IST)" error={er('due_at')}><input type="datetime-local" value={v.due_at} onChange={set('due_at')} className={inputClass} /></Field>
        <Field label="Main takeaway" hint="What should the viewer remember?"><textarea rows={2} value={v.takeaway} onChange={set('takeaway')} maxLength={600} className={area} /></Field>
        <details open={Boolean(item)} className="rounded-xl border border-line"><summary className="cursor-pointer px-3.5 py-3 text-sm font-semibold">More: audience, angle, CTA, links, dates (optional)</summary>
          <div className="space-y-4 border-t border-line p-3.5">
            <Field label="Audience"><input value={v.audience} onChange={set('audience')} maxLength={300} placeholder="Example: B.Com graduates" className={inputClass} /></Field>
            <Field label="Suggested angle"><textarea rows={2} value={v.angle} onChange={set('angle')} maxLength={2000} className={area} /></Field>
            <Field label="CTA"><input value={v.cta} onChange={set('cta')} maxLength={200} placeholder="Example: Book a free demo" className={inputClass} /></Field>
            <Field label="Reference links" hint="One link on each line" error={er('links')}><textarea rows={2} value={v.links} onChange={set('links')} inputMode="url" className={area} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Priority"><select value={v.priority} onChange={set('priority')} className={inputClass}>{Object.entries(PRIORITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label="Course"><select value={v.course} onChange={set('course')} className={inputClass}><option value="">None</option>{courses.map((c) => <option key={c}>{c}</option>)}</select></Field></div>
            <Field label="Campaign"><input value={v.campaign} onChange={set('campaign')} maxLength={80} placeholder="Example: January free demo week" className={inputClass} /></Field>
            <Field label="Planned posting date (IST)" hint="Only a plan. Posting is done by hand."><input type="datetime-local" value={v.publish_at} onChange={set('publish_at')} className={inputClass} /></Field>
          </div></details>
        {bad && !['title', 'platform', 'owner_id', 'due_at', 'links'].includes(bad.field ?? '') && <p role="alert" className="text-sm font-medium text-bad">{bad.message}</p>}
        <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Saving…' : item ? 'Save brief' : 'Assign content'}</button>
      </form>
    </Sheet>
  )
}
