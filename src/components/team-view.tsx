'use client'

import { LayoutGrid, MessageCircleOff, MoreVertical, Search, Table2, UserX } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { setMemberActive } from '@/lib/actions'
import { removalCheck, removeMember, setWhatsapp } from '@/lib/team-actions'
import { ago } from '@/lib/leads'
import { Sheet, useToast } from './client'
import { Avatar, button, Empty, inputClass, Pill, RolePill } from './ui'

export type Row = { id: string; full_name: string; role: 'admin' | 'manager' | 'caller'; manager_id: string | null; is_active: boolean; peer: boolean
  calls: number; connected: number; demos: number; tasks_done: number; overdue: number; open_leads: number; enrolled: number; updates: number; update_today: boolean; last_activity: string | null; has_whatsapp: boolean }
const CHIPS = [['all', 'All'], ['manager', 'Managers'], ['caller', 'Callers'], ['off', 'Deactivated']] as const

export function TeamView({ rows, me, start, range, names }: { rows: Row[]; me: { id: string; role: string }; start: string; range: string; names: Record<string, string> }) {
  const router = useRouter(); const admin = me.role === 'admin'
  const [chip, setChip] = useState(start); const [q, setQ] = useState(''); const [table, setTable] = useState(false); const [menu, setMenu] = useState<Row | null>(null)
  useEffect(() => { try { setTable(localStorage.getItem('crm-team-view') === 'table') } catch {} }, [])
  const list = rows.filter((r) => (chip === 'off' ? !r.is_active : r.is_active && (chip === 'all' || r.role === chip || (chip === 'today' && r.last_activity)))).filter((r) => !q || r.full_name.toLowerCase().includes(q.toLowerCase()))
  const missing = rows.filter((r) => r.is_active && r.role !== 'admin' && !r.peer && !r.update_today)
  const setRange = (v: string) => router.push(`/team?range=${v}${chip !== 'all' ? `&show=${chip}` : ''}`)
  return (
    <>
      {missing.length > 0 && range === 'today' && <p className="mb-4 rounded-lg bg-warn-bg p-3 text-sm text-warn"><b>Daily update not in yet:</b> {missing.map((m) => m.full_name).join(', ')}</p>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className={inputClass + ' pl-10'} /></label>
        <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range" className={inputClass + ' w-auto'}><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">Last 7 days</option></select>
        <button onClick={() => { const v = !table; setTable(v); try { localStorage.setItem('crm-team-view', v ? 'table' : 'cards') } catch {} }} aria-label={table ? 'Show cards' : 'Show table'} className={button('secondary', 'sm') + ' max-lg:hidden'}>{table ? <LayoutGrid size={18} /> : <Table2 size={18} />}</button>
      </div>
      <div className="scrollbar-none -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {CHIPS.filter(([k]) => k !== 'off' || admin).map(([k, l]) => <button key={k} onClick={() => setChip(k)} aria-pressed={chip === k} className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold ${chip === k ? 'bg-blue text-on-blue' : 'border border-line bg-surface'}`}>{l}</button>)}
      </div>
      {!list.length ? <Empty icon={<UserX size={24} />} title="No one here" text="Nobody matches this right now." /> : table ? (
        <div className="card overflow-x-auto max-lg:hidden"><table className="w-full text-left text-sm">
          <thead className="text-muted"><tr>{['Person', 'Calls', 'Connected', 'Demos', 'Tasks done', 'Overdue', 'Open leads', 'Update', 'Last active', ''].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">{list.map((r) => <tr key={r.id}>
            <td className="px-3 py-2"><Link href={`/team/${r.id}`} className="flex items-center gap-2 font-medium hover:underline"><Avatar name={r.full_name} size={28} />{r.full_name}</Link></td>
            {[r.calls, r.connected, r.demos, r.tasks_done].map((n, i) => <td key={i} className="px-3 tabular-nums">{n}</td>)}
            <td className={`px-3 tabular-nums ${r.overdue ? 'font-semibold text-bad' : ''}`}>{r.overdue}</td><td className="px-3 tabular-nums">{r.open_leads}</td>
            <td className="px-3">{r.role === 'admin' ? '—' : r.update_today ? <span className="text-ok">Submitted</span> : <span className="text-warn">Missing</span>}</td>
            <td className="px-3 text-muted">{r.last_activity ? ago(r.last_activity) : 'Never'}</td>
            <td className="px-3">{admin && r.id !== me.id && <button onClick={() => setMenu(r)} aria-label={`Actions for ${r.full_name}`} className="flex size-10 items-center justify-center rounded-lg hover:bg-tint"><MoreVertical size={18} /></button>}</td>
          </tr>)}</tbody></table></div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((r) => (
          <li key={r.id} className="card p-4">
            <div className="flex items-start gap-3">
              <Link href={r.peer ? '#' : `/team/${r.id}`} aria-disabled={r.peer} className="flex min-w-0 flex-1 items-center gap-3"><Avatar name={r.full_name} size={44} />
                <span className="min-w-0"><span className="block truncate font-semibold">{r.full_name}</span><span className="mt-0.5 flex flex-wrap items-center gap-1.5"><RolePill role={r.role} />{!r.is_active && <Pill tone="red">Deactivated</Pill>}{r.peer && <span className="text-xs text-muted">Other Manager</span>}</span>
                  {r.manager_id && names[r.manager_id] && !r.peer && <span className="block truncate text-xs text-muted">Reports to {names[r.manager_id]}</span>}</span></Link>
              {admin && r.id !== me.id && <button onClick={() => setMenu(r)} aria-label={`Actions for ${r.full_name}`} className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-tint"><MoreVertical size={20} /></button>}
            </div>
            <dl className="mt-3 grid grid-cols-4 gap-1 text-center">{[['Calls', r.calls], ['Connect', r.connected], ['Tasks', r.tasks_done], ['Overdue', r.overdue]].map(([l, n]) => <div key={l as string} className="rounded-lg bg-bg py-2"><dd className={`text-lg font-bold tabular-nums ${l === 'Overdue' && Number(n) > 0 ? 'text-bad' : ''}`}>{n}</dd><dt className="text-[11px] text-muted">{l}</dt></div>)}</dl>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              {r.role !== 'admin' && (r.update_today ? <span className="font-semibold text-ok">Daily update in</span> : <span className="font-semibold text-warn">Daily update missing</span>)}
              <span>{r.last_activity ? `Active ${ago(r.last_activity)}` : 'Not active yet'}</span>
              {admin && !r.has_whatsapp && <span className="inline-flex items-center gap-1"><MessageCircleOff size={13} aria-hidden /> No WhatsApp: in-app only</span>}
            </p>
          </li>))}</ul>
      )}
      {menu && <MemberMenu r={menu} rows={rows} onClose={() => setMenu(null)} />}
    </>
  )
}

export function MemberMenu({ r, rows, onClose }: { r: Pick<Row, 'id' | 'full_name' | 'is_active'>; rows: Pick<Row, 'id' | 'full_name' | 'role' | 'is_active'>[]; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [step, setStep] = useState<'menu' | 'wa' | 'remove'>('menu')
  if (step === 'wa') return <WhatsAppNumber id={r.id} name={r.full_name} onClose={onClose} />
  if (step === 'remove') return <RemoveMember r={r} rows={rows} onClose={onClose} />
  return (
    <Sheet title={r.full_name} onClose={onClose}>
      <ul className="divide-y divide-line">
        <li><Link href={`/team/${r.id}`} className="flex min-h-14 items-center font-medium">Open full history</Link></li>
        <li><Link href="/settings/users" className="flex min-h-14 items-center font-medium">Edit role, reporting, targets, password</Link></li>
        <li><button onClick={() => setStep('wa')} className="flex min-h-14 w-full items-center text-left font-medium">WhatsApp number</button></li>
        <li><button disabled={busy} onClick={() => { if (r.is_active && !confirm(`Deactivate ${r.full_name}? They lose access now. All history stays and you can reactivate anytime.`)) return; go(async () => { const x = await setMemberActive(r.id, !r.is_active); toast(x); onClose(); router.refresh() }) }} className="flex min-h-14 w-full items-center text-left font-medium">{r.is_active ? 'Deactivate (temporary)' : 'Reactivate'}</button></li>
      </ul>
      <button onClick={() => setStep('remove')} className={button('danger') + ' mt-4 w-full'}>Remove permanently</button>
    </Sheet>
  )
}

function WhatsAppNumber({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [n, setN] = useState(''); const [opt, setOpt] = useState(true); const [e, setE] = useState('')
  return (
    <Sheet title={`WhatsApp for ${name}`} onClose={onClose}>
      <p className="mb-3 text-sm text-muted">Used only for work alerts (new tasks, approvals, reminders). Leave empty to keep alerts in the CRM only.</p>
      <label className="mb-1 block text-sm font-medium" htmlFor="wa-n">WhatsApp number</label>
      <input id="wa-n" value={n} onChange={(x) => setN(x.target.value)} inputMode="tel" placeholder="98765 43210" className={inputClass} data-focus />
      {e && <p className="mt-1 text-sm text-bad">{e}</p>}
      <label className="my-3 flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={opt} onChange={(x) => setOpt(x.target.checked)} className="size-5" /> They agreed to get work alerts on WhatsApp</label>
      <button disabled={busy} onClick={() => go(async () => { const r = await setWhatsapp(id, n, opt); if (r?.ok) { toast(r); onClose(); router.refresh() } else setE(r?.message ?? '') })} className={button() + ' w-full'}>Save</button>
    </Sheet>
  )
}

function RemoveMember({ r, rows, onClose }: { r: Pick<Row, 'id' | 'full_name'>; rows: Pick<Row, 'id' | 'full_name' | 'role' | 'is_active'>[]; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [c, setC] = useState<Awaited<ReturnType<typeof removalCheck>>>(null); const [step, setStep] = useState(1); const [owner, setOwner] = useState(''); const [typed, setTyped] = useState(''); const [e, setE] = useState('')
  const others = rows.filter((x) => x.is_active && x.id !== r.id)
  useEffect(() => { void removalCheck(r.id).then((x) => { setC(x); setOwner(others.find((o) => o.role === 'admin')?.id ?? others[0]?.id ?? '') }) }, [r.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <Sheet title="Remove permanently" onClose={onClose}><p className="text-sm text-muted">Checking their open work…</p></Sheet>
  if (c.is_self || c.last_admin) return <Sheet title="Remove permanently" onClose={onClose}><p className="font-medium">{c.is_self ? 'You cannot remove yourself.' : 'This is the last Admin and cannot be removed.'}</p></Sheet>
  return (
    <Sheet title={`Remove ${r.full_name}`} onClose={onClose}>
      <p className="mb-3 text-sm font-semibold text-muted">Step {step} of 2</p>
      {step === 1 ? <>
        <ul className="mb-4 grid grid-cols-2 gap-2 text-sm">{[['Open leads', c.open_leads], ['Live tasks', c.live_tasks], ['Tasks they sent for review', c.pending_assigned], ['Upcoming meetings', c.meetings], ['People reporting to them', c.reports]].map(([l, n]) => <li key={l as string} className="rounded-lg bg-bg p-3"><b className="block text-xl tabular-nums">{n}</b>{l}</li>)}</ul>
        <label className="mb-1 block text-sm font-medium" htmlFor="rm-o">Who takes over their open leads and tasks?</label>
        <select id="rm-o" value={owner} onChange={(x) => setOwner(x.target.value)} className={inputClass + ' mb-2'}>{others.map((o) => <option key={o.id} value={o.id}>{o.full_name} ({o.role === 'admin' ? 'Admin' : o.role === 'manager' ? 'Manager' : 'Caller'})</option>)}</select>
        <p className="mb-4 text-xs text-muted">Tasks they sent that are still waiting for review are withdrawn. People reporting to them move to this person (or to the Admin).</p>
        <button disabled={!owner} onClick={() => setStep(2)} className={button() + ' w-full'}>Next</button>
      </> : <>
        <div className="mb-4 rounded-lg bg-bad-bg p-3 text-sm text-bad"><p className="font-semibold">This cannot be undone.</p><p>Their login is destroyed and their profile details are cleared. Their calls, completed tasks, notes and daily updates stay for reports, shown as “{r.full_name} (removed)”. To pause someone instead, use Deactivate.</p></div>
        <label className="mb-1 block text-sm font-medium" htmlFor="rm-n">Type <b>{r.full_name}</b> to confirm</label>
        <input id="rm-n" value={typed} onChange={(x) => setTyped(x.target.value)} autoComplete="off" className={inputClass} data-focus />
        {e && <p className="mt-1 text-sm text-bad">{e}</p>}
        <div className="mt-4 grid grid-cols-[1fr_2fr] gap-2"><button onClick={() => setStep(1)} className={button('secondary')}>Back</button>
          <button disabled={busy || typed.trim().toLowerCase() !== r.full_name.toLowerCase()} onClick={() => go(async () => { const x = await removeMember(r.id, owner, typed); if (x?.ok) { toast(x); onClose(); router.push('/team') ; router.refresh() } else setE(x?.message ?? '') })} className={button('danger')}>{busy ? 'Removing…' : 'Remove permanently'}</button></div>
      </>}
    </Sheet>
  )
}
