'use client'

import { Download, Info, Megaphone, Pin, PinOff, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { postAnnouncement, removeAnnouncement } from '@/lib/workspace-actions'
import { lastSeen } from '@/lib/format'
import { chainOf, RAG, roleName, toCsv, type Announcement, type Dept, type Line, type Progress } from '@/lib/workspace'
import { Sheet, useToast } from './client'
import { DeptChip, RagPill } from './people-bits'
import { Avatar, button, Field, Input, inputClass } from './ui'

/* ---------- announcements ---------- */
export function Announcements({ list, depts, me, canPostAll, postDepts, dept }: { list: Announcement[]; depts: Dept[]; me: { id: string; role: string }; canPostAll: boolean; postDepts: string[]; dept?: string }) {
  const [open, setOpen] = useState(false); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter()
  const short = Object.fromEntries(depts.map((d) => [d.id, d]))
  const can = canPostAll || postDepts.length > 0
  return (
    <section aria-label="Announcements" className="min-w-0">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">Announcements</h2>{can && <button onClick={() => setOpen(true)} className={button('secondary', 'sm')}><Megaphone size={18} /> Post</button>}</div>
      {list.length ? (
        <ul className="space-y-2">{list.map((a) => (
          <li key={a.id} className="card border-l-4 border-l-blue p-3.5">
            <div className="flex items-start gap-2">
              <Pin size={16} className="mt-1 shrink-0 text-blue-text" aria-label="Pinned" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{a.title}</p>
                {a.body && <p className="mt-0.5 whitespace-pre-line break-words text-sm">{a.body}</p>}
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">{a.author_name} · {lastSeen(a.created_at).replace('Active ', '')}{a.department_id && short[a.department_id] && <DeptChip d={short[a.department_id]} />}</p>
              </div>
              {(me.role === 'admin' || a.author_id === me.id) && <span className="flex shrink-0">
                <button disabled={busy} onClick={() => go(async () => { toast(await removeAnnouncement(a.id, true)); router.refresh() })} aria-label={`Unpin: ${a.title}`} title="Unpin" className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-tint"><PinOff size={18} /></button>
                <button disabled={busy} onClick={() => { if (confirm('Delete this announcement?')) go(async () => { toast(await removeAnnouncement(a.id, false)); router.refresh() }) }} aria-label={`Delete: ${a.title}`} title="Delete" className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-tint"><Trash2 size={18} /></button>
              </span>}
            </div>
          </li>))}</ul>
      ) : <p className="card p-4 text-sm text-muted">No pinned announcements.{can ? ' Post one to pin it on everyone’s Home.' : ''}</p>}
      {open && <PostSheet depts={depts.filter((d) => postDepts.includes(d.id))} canAll={canPostAll} dept={dept} onClose={() => setOpen(false)} />}
    </section>
  )
}
function PostSheet({ depts, canAll, dept, onClose }: { depts: Dept[]; canAll: boolean; dept?: string; onClose: () => void }) {
  const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter(); const [err, setErr] = useState<{ message: string; field?: string } | null>(null)
  return (
    <Sheet title="Post an announcement" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget)
        go(async () => { const r = await postAnnouncement({ title: String(f.get('title')), body: String(f.get('body')), department_id: String(f.get('dept') ?? ''), pin_days: String(f.get('days')) }); if (r?.ok) { toast(r); onClose(); router.refresh() } else setErr(r) })
      }}>
        <Field label="Headline" error={err?.field === 'title' ? err.message : undefined}><Input name="title" data-focus maxLength={120} /></Field>
        <Field label="Details (optional)"><textarea name="body" rows={3} maxLength={4000} className={inputClass + ' h-auto py-2'} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Who sees it"><select name="dept" defaultValue={dept ?? (canAll ? '' : depts[0]?.id)} className={inputClass}>{canAll && <option value="">Everyone</option>}{depts.map((d) => <option key={d.id} value={d.id}>{d.short} team</option>)}</select></Field>
          <Field label="Pin for"><select name="days" defaultValue="7" className={inputClass}><option value="1">1 day</option><option value="3">3 days</option><option value="7">1 week</option><option value="14">2 weeks</option><option value="30">1 month</option></select></Field>
        </div>
        <p className="text-sm text-muted">Everyone who can see it gets an in-app notification (and WhatsApp, if switched on).</p>
        {err && !err.field && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
        <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Posting…' : 'Post and pin'}</button>
      </form>
    </Sheet>
  )
}

/* ---------- Everyone's Progress ---------- */
const ORDER = { red: 0, amber: 1, green: 2, away: 3 }
export function ProgressBoard({ rows, depts, lines, me, range, compact = false, thresholds }: { rows: Progress[]; depts: Dept[]; lines: Line[]; me: { id: string; role: string }; range: string; compact?: boolean; thresholds: { green_pct: number; amber_pct: number; red_overdue: number; overloaded: number } }) {
  const router = useRouter(); const path = usePathname(); const sp = useSearchParams()
  const [dept, setDept] = useState(''); const [line, setLine] = useState(''); const [q, setQ] = useState(''); const [why, setWhy] = useState(false)
  const short = Object.fromEntries(depts.map((d) => [d.id, d]))
  const managers = rows.filter((r) => r.role !== 'caller')
  const founder = rows.find((r) => r.role === 'admin')
  const dual = new Set(rows.filter((r) => r.managers.length > 1).map((r) => r.id))
  const shown = useMemo(() => {
    let list = rows
    if (dept) list = list.filter((r) => r.departments.includes(dept))
    if (line === 'dual') list = list.filter((r) => dual.has(r.id))
    else if (line.startsWith('direct:')) list = list.filter((r) => r.managers.includes(line.slice(7)) && lines.some((l) => l.user_id === r.id && l.manager_id === line.slice(7) && l.is_primary))
    else if (line.startsWith('chain:')) { const c = chainOf(lines, line.slice(6)); list = list.filter((r) => c.has(r.id)) }
    if (q.trim()) list = list.filter((r) => r.full_name.toLowerCase().includes(q.trim().toLowerCase()))
    return [...list].sort((a, b) => ORDER[a.rag] - ORDER[b.rag] || b.overdue - a.overdue || a.full_name.localeCompare(b.full_name))
  }, [rows, dept, line, q, lines]) // eslint-disable-line react-hooks/exhaustive-deps
  const setRange = (v: string) => { const u = new URLSearchParams(sp.toString()); u.set('range', v); router.push(`${path}?${u}`) }
  const csv = () => {
    const data = toCsv([['Name', 'Role', 'Title', 'Departments', 'Status', 'Why', 'Done', 'Due', 'Done of due so far', 'Completion %', 'Overdue', 'Blocked', 'In progress', 'Not started', 'Workload', 'Daily update today', 'Streak', 'Calls', 'Connected', 'Demos', 'Last active'],
      ...shown.map((r) => [r.full_name, roleName(r.role), r.title, r.departments.map((d) => short[d]?.short ?? d).join(' / '), RAG[r.rag].label, r.rag_reason, r.done, r.due, `${r.done_of_due}/${r.due_so_far}`, r.pct, r.overdue, r.blocked, r.in_progress, r.not_started, r.workload,
        r.update_today ? (r.update_late ? 'Late' : 'Yes') : r.update_missing ? 'Missing' : 'Not yet', r.streak, r.calls, r.connected, r.demos, r.last_active ?? ''])])
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + data], { type: 'text/csv' })); a.download = `naukrisala-progress-${range}.csv`; a.click()
  }
  const upd = (r: Progress) => (r.role === 'admin' ? <span className="text-muted">—</span> : r.update_today ? <span className={r.update_late ? 'font-semibold text-warn' : 'font-semibold text-ok'}>{r.update_late ? 'Late' : 'Sent ✓'}</span> : r.update_missing ? <span className="font-semibold text-bad">Missing</span> : <span className="text-muted">Not yet</span>)
  return (
    <div className="min-w-0">
      {!compact && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex rounded-[10px] border border-line bg-surface p-1">{[['today', 'Today'], ['week', 'This week'], ['last_week', 'Last week']].map(([k, l]) => <button key={k} onClick={() => setRange(k)} aria-pressed={range === k} className={`h-9 rounded-lg px-3 text-sm font-semibold ${range === k ? 'bg-tint text-blue-text' : 'text-muted'}`}>{l}</button>)}</div>
          <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Filter by department" className={inputClass + ' h-11 w-auto min-w-36 text-sm'}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.short}</option>)}</select>
          <select value={line} onChange={(e) => setLine(e.target.value)} aria-label="Filter by reporting line" className={inputClass + ' h-11 w-auto min-w-40 text-sm'}>
            <option value="">All reporting lines</option>
            {managers.filter((m) => m.role === 'manager').map((m) => <option key={m.id} value={`chain:${m.id}`}>{m.full_name.split(' ')[0]}&apos;s chain</option>)}
            <option value="dual">Dual reporting</option>
            {founder && <option value={`direct:${founder.id}`}>Direct to {founder.full_name.split(' ')[0]}</option>}
          </select>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name" aria-label="Search name" className={inputClass + ' h-11 w-40 text-sm'} />
          <span className="flex flex-wrap gap-2 sm:ml-auto">
            <button onClick={() => setWhy(true)} className={button('ghost', 'sm')}><Info size={18} /> How it’s worked out</button>
            <button onClick={csv} className={button('secondary', 'sm')}><Download size={18} /> Export CSV</button>
          </span>
        </div>
      )}
      {!shown.length ? <p className="card p-5 text-sm text-muted">Nobody matches these filters.</p> : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted"><tr>
                <th className="px-3 py-2.5 font-semibold">Person</th><th className="px-3 py-2.5 font-semibold">Status</th><th className="px-3 py-2.5 text-right font-semibold">Done / due</th>
                <th className="px-3 py-2.5 text-right font-semibold">Overdue</th><th className="px-3 py-2.5 text-right font-semibold">Blocked</th><th className="px-3 py-2.5 font-semibold">Daily update</th>
                {!compact && <th className="px-3 py-2.5 text-right font-semibold">Workload</th>}<th className="px-3 py-2.5 font-semibold">Last active</th></tr></thead>
              <tbody className="divide-y divide-line">{shown.map((r) => (
                <tr key={r.id} className="hover:bg-tint/40">
                  <td className="px-3 py-2"><Link href={`/team/${r.id}`} className="flex min-h-11 items-center gap-2.5"><Avatar name={r.full_name} size={32} /><span className="min-w-0"><span className="block truncate font-semibold">{r.full_name}</span><span className="block truncate text-xs text-muted">{r.departments.map((d) => short[d]?.short ?? d).join(' · ') || roleName(r.role)}</span></span></Link></td>
                  <td className="px-3 py-2"><RagPill rag={r.rag} reason={r.rag_reason} />{r.rag_reason && <span className="mt-0.5 block max-w-52 truncate text-xs text-muted">{r.rag_reason}</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums"><b>{r.done}</b> / {r.due}{r.pct != null && <span className="block text-xs text-muted">{r.pct}% of due so far</span>}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${r.overdue ? 'font-semibold text-bad' : 'text-muted'}`}>{r.overdue}</td>
                  <td className={`px-3 py-2 text-right tabular-nums ${r.blocked ? 'font-semibold text-bad' : 'text-muted'}`}>{r.blocked}</td>
                  <td className="px-3 py-2">{upd(r)}{r.streak > 0 && <span className="block text-xs text-muted">{r.streak}-day streak</span>}</td>
                  {!compact && <td className={`px-3 py-2 text-right tabular-nums ${r.workload > thresholds.overloaded ? 'font-semibold text-bad' : ''}`}>{r.workload}{r.workload > thresholds.overloaded && <span className="block text-xs">Overloaded</span>}</td>}
                  <td className="px-3 py-2 text-xs text-muted">{lastSeen(r.last_active).replace('Active ', '')}</td>
                </tr>))}</tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">{shown.map((r) => (
            <li key={r.id}><Link href={`/team/${r.id}`} className="card flex items-start gap-3 p-3.5">
              <Avatar name={r.full_name} size={40} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{r.full_name}</span><RagPill rag={r.rag} /></span>
                <span className="mt-0.5 block truncate text-xs text-muted">{r.departments.map((d) => short[d]?.short ?? d).join(' · ') || roleName(r.role)}</span>
                <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs"><span>Done <b>{r.done}</b>/{r.due}</span><span className={r.overdue ? 'font-semibold text-bad' : ''}>Overdue {r.overdue}</span>{r.blocked > 0 && <span className="font-semibold text-bad">Blocked {r.blocked}</span>}<span>Update: {upd(r)}</span>{r.workload > thresholds.overloaded && <span className="font-semibold text-bad">Overloaded</span>}</span>
              </span>
            </Link></li>))}</ul>
        </>
      )}
      {why && (
        <Sheet title="How progress is worked out" onClose={() => setWhy(false)}>
          <ul className="space-y-3 text-sm">
            <li><b>Completion %</b> = tasks done ÷ tasks due so far in the period. Overdue tasks are counted separately, never hidden inside the %.</li>
            <li><span className="font-semibold text-ok">Green (on track)</span>: completion at least {thresholds.green_pct}%, nothing overdue, daily update sent on time.</li>
            <li><span className="font-semibold text-warn">Amber (at risk)</span>: completion {thresholds.amber_pct}–{thresholds.green_pct - 1}%, or 1–{thresholds.red_overdue - 1} overdue, or the daily update was late.</li>
            <li><span className="font-semibold text-bad">Red (stuck)</span>: completion below {thresholds.amber_pct}%, or {thresholds.red_overdue}+ overdue, or a task blocked over 24 hours, or the daily update missing after the deadline.</li>
            <li><b>Away</b> people (on leave) are never red.</li>
            <li><b>Streak</b> = working days in a row (Monday to Saturday) with the daily update sent before the deadline. Sundays don’t count.</li>
            <li><b>Workload</b> = open tasks weighted by priority (Urgent/High 3, Normal 2, Low 1). Above {thresholds.overloaded} shows as overloaded, so work is spread fairly.</li>
          </ul>
          {me.role === 'admin' && <Link href="/settings/organisation#thresholds" className={button('secondary', 'sm') + ' mt-4'}>Change thresholds</Link>}
        </Sheet>
      )}
    </div>
  )
}
