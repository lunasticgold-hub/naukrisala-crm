'use client'

import { MessageCircle, Plus, Target } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { showPhone } from '@/lib/format'
import { addFeedback, saveGoal, updateGoal } from '@/lib/workspace-actions'
import type { Goal, Kpi } from '@/lib/workspace'
import { Sheet, useToast } from './client'
import { MemberMenu } from './team-view'
import { button, Field, Input, inputClass } from './ui'

export function WhatsAppRow({ u, me, rows }: { u: { id: string; full_name: string; is_active: boolean; whatsapp: string | null }; me: { id: string; role: string }; rows: { id: string; full_name: string; role: 'admin' | 'manager' | 'caller'; is_active: boolean }[] }) {
  const [menu, setMenu] = useState(false)
  const admin = me.role === 'admin'
  return (
    <section className="card flex flex-wrap items-center gap-3 p-4">
      <MessageCircle size={20} className="text-[#25D366]" aria-hidden />
      <span className="min-w-0 flex-1"><span className="block text-sm text-muted">WhatsApp for work alerts</span><span className="font-medium">{u.whatsapp ? showPhone(u.whatsapp) : 'Not added: alerts stay in the CRM'}</span></span>
      {admin && u.id !== me.id && <button onClick={() => setMenu(true)} className={button('secondary', 'sm')}>Number, remove</button>}
      {admin && u.id === me.id && <Link href="/settings/whatsapp" className={button('secondary', 'sm')}>WhatsApp settings</Link>}
      {menu && <MemberMenu r={u} rows={rows} onClose={() => setMenu(false)} />}
    </section>
  )
}

export function Feedback({ user, list, canAdd }: { user: string; list: { id: number; author_name: string; body: string; created_at: string }[]; canAdd: boolean }) {
  const [text, setText] = useState(''); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  return (
    <section>
      <h2 className="mb-1 text-lg font-semibold">Manager feedback</h2>
      <p className="mb-3 text-xs text-muted">Private: only this person, their managers and Admin see it.</p>
      <ul className="mb-3 space-y-2">{list.map((f) => <li key={f.id} className="card p-3"><p className="whitespace-pre-line break-words text-sm">{f.body}</p><p className="mt-1 text-xs text-muted">{f.author_name} · {new Date(f.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p></li>)}
        {!list.length && <li className="card p-3 text-sm text-muted">No feedback yet.</li>}</ul>
      {canAdd && <div className="flex gap-2"><textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Write feedback" aria-label="Feedback" className={inputClass + ' h-auto flex-1 py-2'} />
        <button disabled={busy || !text.trim()} onClick={() => go(async () => { const r = await addFeedback(user, text); toast(r); if (r?.ok) { setText(''); router.refresh() } })} className={button('secondary', 'sm') + ' self-end'}>Save</button></div>}
    </section>
  )
}

export function Goals({ user, goals, kpis, canSet, isMe }: { user: string; goals: Goal[]; kpis: Kpi[]; canSet: boolean; isMe: boolean }) {
  const [adding, setAdding] = useState(false); const [edit, setEdit] = useState<Goal | null>(null); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">Goals</h2>{canSet && <button onClick={() => setAdding(true)} className={button('ghost', 'sm')}><Plus size={18} /> Set goal</button>}</div>
      {goals.length ? <ul className="space-y-2">{goals.map((g) => (
        <li key={g.id} className="card p-3.5">
          <div className="flex items-start justify-between gap-2"><span className="font-medium">{g.title}</span><b className={`tabular-nums ${g.pct >= 100 ? 'text-ok' : ''}`}>{g.pct}%</b></div>
          <p className="text-xs text-muted">{g.actual} of {g.target}{g.unit ? ` ${g.unit}` : ''} · {g.manual ? 'entered by hand' : `counted from ${g.kpi_name}`} · till {new Date(g.period_end + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</p>
          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-blue" style={{ width: `${Math.min(100, g.pct)}%` }} /></span>
          <div className="mt-2 flex flex-wrap gap-2">
            {g.manual && (isMe || g.can_edit) && <button onClick={() => setEdit(g)} className={button('secondary', 'sm')}>Update</button>}
            {g.proof_link && <a href={g.proof_link} target="_blank" rel="noreferrer" className={button('ghost', 'sm')}>Proof</a>}
            {g.can_edit && <button disabled={busy} onClick={() => { if (confirm('Remove this goal?')) go(async () => { toast(await updateGoal(g.id, 0, '', true)); router.refresh() }) }} className={button('ghost', 'sm')}>Remove</button>}
          </div>
        </li>))}</ul> : <p className="card flex items-center gap-2 p-4 text-sm text-muted"><Target size={18} /> No goals for this week or month.</p>}
      {adding && <Sheet title="Set a goal" onClose={() => setAdding(false)}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); go(async () => { const r = await saveGoal({ user_id: user, title: String(f.get('title')), target: String(f.get('target')), kpi_id: String(f.get('kpi')), period: String(f.get('period')) }); toast(r); if (r?.ok) { setAdding(false); router.refresh() } }) }}>
          <Field label="Goal"><Input name="title" data-focus placeholder="e.g. 10 interviews scheduled" /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Target"><Input name="target" inputMode="decimal" /></Field>
            <Field label="Period"><select name="period" className={inputClass}><option value="week">This week</option><option value="month">This month</option></select></Field></div>
          <Field label="Count it from" hint="Pick a department number to count automatically, or enter progress by hand."><select name="kpi" className={inputClass}><option value="">By hand (with proof link)</option>{kpis.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></Field>
          <button disabled={busy} className={button() + ' w-full'}>Save goal</button>
        </form></Sheet>}
      {edit && <Sheet title={edit.title} onClose={() => setEdit(null)}>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); go(async () => { const r = await updateGoal(edit.id, Number(f.get('actual')), String(f.get('proof'))); toast(r); if (r?.ok) { setEdit(null); router.refresh() } }) }}>
          <Field label={`Done so far (target ${edit.target})`}><Input name="actual" data-focus inputMode="decimal" defaultValue={String(edit.actual)} /></Field>
          <Field label="Proof link (optional)"><Input name="proof" inputMode="url" placeholder="https://…" defaultValue={edit.proof_link ?? ''} /></Field>
          <button disabled={busy} className={button() + ' w-full'}>Save progress</button>
        </form></Sheet>}
    </section>
  )
}
