'use client'

import { Check, ClipboardPen } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { submitUpdate } from '@/lib/team-actions'
import { enqueue, offline } from '@/lib/outbox'
import { shortWhen } from '@/lib/leads'
import { DeleteButton } from './trash-ui'
import { useToast } from './client'
import { UpdateCard } from './person-extras'
import { button, Empty, inputClass, PageHead } from './ui'

type Upd = Parameters<typeof UpdateCard>[0]['d'] & { user_id: string }
type P = { id: string; full_name: string; role: string; is_active: boolean }

export function DailyUpdates({ me, updates, stats, mine, people, due, today, filter, waConnected, adminWa, kpis = [], calling = true }: { me: { id: string; role: string; name: string }; updates: Upd[]; stats: Record<string, number>; mine: Upd | null; people: P[]; due: string; today: string; filter: { person: string; day: string }; waConnected: boolean; adminWa: string | null; kpis?: { id: number; name: string; unit: string; dept: string }[]; calling?: boolean }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [err, setErr] = useState<{ message: string; field?: string } | null>(null)
  const [editing, setEditing] = useState(!mine); const [had, setHad] = useState(mine?.id); if (had !== mine?.id) { setHad(mine?.id); setEditing(!mine) }; const [sentNow, setSentNow] = useState(false)
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name]))
  const submits = me.role !== 'admin'
  const sees = me.role !== 'caller'
  const team = people.filter((p) => p.is_active && p.role !== 'admin' && p.id !== me.id)
  const todayIds = new Set(updates.filter((u) => u.day === today).map((u) => u.user_id))
  const missing = team.filter((p) => !todayIds.has(p.id))
  const week = new Date(Date.now() + 330 * 60000 - 6 * 864e5).toISOString().slice(0, 10)
  const streak = (id: string) => new Set(updates.filter((u) => u.user_id === id && u.day >= week).map((u) => u.day)).size
  const others = updates.filter((u) => u.user_id !== me.id || sees)
  const nav = (k: string, v: string) => { const q = new URLSearchParams({ ...filter, [k]: v }); for (const [a, b] of [...q]) if (!b) q.delete(a); router.push('/updates?' + q.toString()) }

  return (
    <div className="mx-auto max-w-3xl pb-24 sm:pb-6">
      <PageHead title="Daily update" sub={submits ? `Send it before ${new Date('2000-01-01T' + due).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} every day. Takes under 2 minutes.` : 'Everyone’s end-of-day updates.'} />
      {submits && (
        <section className="mb-6">
          <div className="mb-3 flex flex-wrap gap-2">{[...(calling ? [['Calls made', stats.calls], ['Connected', stats.connected], ['Demos booked', stats.demos]] : []), ['Tasks done', stats.tasks_done]].map(([l, n]) => <span key={l as string} className="rounded-full bg-tint px-3 py-1.5 text-sm font-semibold text-blue-text">{l} <b className="tabular-nums">{n ?? 0}</b></span>)}</div>
          <p className="mb-3 text-xs text-muted">These numbers come from the CRM automatically.</p>
          {mine && !editing ? (
            <div className="card p-4">
              <p className="flex items-center gap-2 font-semibold text-ok"><Check size={20} /> Sent {shortWhen(mine.submitted_at)}{mine.edited_at && ' · edited'}</p>
              <p className="mt-1 text-sm text-muted">{sentNow || !mine.edited_at ? (waConnected ? 'Admin notified in the CRM and on WhatsApp ✓' : 'Admin notified in the CRM ✓') : ''}</p>
              <div className="mt-3"><UpdateCard d={mine} /></div>
              {adminWa && <a href={`https://wa.me/${adminWa.replace(/\D/g, '')}?text=${encodeURIComponent(`📋 Daily update — ${me.name}\nCalls ${mine.auto_stats?.calls ?? 0} · Connected ${mine.auto_stats?.connected ?? 0} · Tasks done ${mine.auto_stats?.tasks_done ?? 0}\nDone: ${mine.done}\nBlocked: ${mine.blocked || 'None'}`)}`} target="_blank" rel="noreferrer" className={button('ghost', 'sm') + ' mt-2'}>{waConnected ? 'Also send on WhatsApp by hand' : 'WhatsApp alerts are off: send it by hand'}</a>}
              <button onClick={() => setEditing(true)} className={button('secondary', 'sm') + ' mt-3'}>Edit today’s update</button> <DeleteButton kind="daily_update" id={mine.id} what="Today’s daily update" label="Delete" className="mt-3" />
            </div>
          ) : (
            <form className="card space-y-4 p-4" onSubmit={(e) => {
              e.preventDefault(); const f = new FormData(e.currentTarget)
              const pl: Record<string, string> = { done: String(f.get('done')), left_over: String(f.get('left')), blocked: String(f.get('blocked')), tomorrow: String(f.get('tomorrow')), ...Object.fromEntries(kpis.map((k) => [`kpi_${k.id}`, String(f.get(`kpi_${k.id}`) ?? '')])) }
              if (offline()) { enqueue('update', pl, 'Daily update'); toast({ ok: true, message: 'No internet. Your update is saved on this phone and will be sent automatically.' }); return }
              go(async () => { const r = await submitUpdate(pl); if (r?.ok) { toast(r); setEditing(false); setSentNow(true); setErr(null); router.refresh() } else setErr(r ?? { message: "Could not send." }) })
            }}>
              {[['done', 'Done today', 'Calls, demos, follow-ups, anything finished', mine?.done], ['left', 'Left / pending', 'What is still open', mine?.left_over], ['blocked', 'Blocked / need help', 'Leave empty if nothing', mine?.blocked], ['tomorrow', 'Tomorrow’s plan', 'Top 2–3 things', mine?.tomorrow]].map(([k, l, ph, v]) => (
                <div key={k as string}><label htmlFor={`du-${k}`} className="mb-1 block font-semibold">{l}{k === 'done' && <span className="text-bad"> *</span>}</label>
                  <textarea id={`du-${k}`} name={k as string} rows={k === 'done' ? 4 : 2} defaultValue={(v as string) ?? ''} placeholder={ph as string} className={inputClass + ' h-auto py-2'} />
                  {err?.field === k && <p className="mt-1 text-sm text-bad">{err?.message}</p>}</div>
              ))}
              {kpis.length > 0 && <fieldset><legend className="mb-1 font-semibold">Today’s numbers</legend><p className="mb-2 text-xs text-muted">For your department page and goals. Leave empty if none.</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{kpis.map((k) => <label key={k.id} className="block text-sm"><span className="mb-1 block font-medium">{k.name}{k.unit ? ` (${k.unit})` : ''}</span>
                  <input name={`kpi_${k.id}`} inputMode="decimal" defaultValue={String((mine as unknown as { kpis?: Record<string, number> })?.kpis?.[k.id] ?? '')} className={inputClass} />{err?.field === `kpi_${k.id}` && <span className="mt-1 block text-sm text-bad">{err.message}</span>}</label>)}</div></fieldset>}
              {err && !err.field?.startsWith('kpi_') && !['done', 'left', 'blocked', 'tomorrow'].includes(err.field ?? '') && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
              <div className="fixed inset-x-0 bottom-16 z-20 border-t border-line bg-surface p-3 sm:static sm:border-0 sm:bg-transparent sm:p-0">
                <button disabled={busy} className={button() + ' w-full'}><ClipboardPen size={18} /> {busy ? 'Sending…' : mine ? 'Save changes' : 'Submit daily update'}</button>
              </div>
            </form>
          )}
        </section>
      )}
      {sees && (
        <>
          {!filter.person && !filter.day && missing.length > 0 && <p className="mb-4 rounded-lg bg-warn-bg p-3 text-sm text-warn"><b>Missing today ({missing.length}):</b> {missing.map((p) => p.full_name).join(', ')}</p>}
          <div className="mb-3 grid grid-cols-2 gap-2">
            <select value={filter.person} onChange={(e) => nav('person', e.target.value)} aria-label="Person" className={inputClass}><option value="">Everyone</option>{people.filter((p) => p.role !== 'admin').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
            <input type="date" value={filter.day} onChange={(e) => nav('day', e.target.value)} aria-label="Date" className={inputClass} />
          </div>
          {team.length > 0 && !filter.day && <div className="scrollbar-none -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">{team.map((p) => <button key={p.id} onClick={() => nav('person', p.id)} className="shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-xs">{p.full_name} · <b>{streak(p.id)}/7</b> days</button>)}</div>}
        </>
      )}
      <h2 className="mb-3 text-lg font-semibold">{sees ? 'Updates' : 'My earlier updates'}</h2>
      {!(sees ? others : updates.filter((u) => u.id !== mine?.id)).length ? <Empty icon={<ClipboardPen size={24} />} title="No updates here" text={sees ? 'Updates appear as soon as people submit them.' : 'Your past updates will be listed here.'} /> : (
        <div className="space-y-3">{(sees ? others : updates.filter((u) => u.id !== mine?.id)).map((u) => <div key={u.id}><UpdateCard d={u} name={sees ? name[u.user_id] : undefined} />{me.role === 'admin' && <DeleteButton kind="daily_update" id={u.id} what={`${name[u.user_id] ?? 'Team member'}, daily update of ${u.day}`} className="mt-1.5" />}</div>)}</div>
      )}
    </div>
  )
}
