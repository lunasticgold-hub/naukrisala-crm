'use client'

import { MessageCircle } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { shortWhen, taskState } from '@/lib/leads'
import { showPhone } from '@/lib/format'
import { MemberMenu } from './team-view'
import { button } from './ui'

type U = { id: string; full_name: string; role: string; is_active: boolean; whatsapp_number: string | null }
type Upd = { id: string; day: string; done: string; left_over: string | null; blocked: string | null; tomorrow: string | null; auto_stats: Record<string, number>; submitted_at: string; edited_at: string | null }
type T = { id: string; title: string; due_at: string | null; status: string; approval_status: string; lead_id: string | null }
type Today = { calls: number; connected: number; demos: number; tasks_done: number; overdue: number; open_leads: number } | undefined

export function UpdateCard({ d, name }: { d: Upd; name?: string }) {
  const s = d.auto_stats ?? {}
  return (
    <article className="card p-4">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted">{name && <b className="text-base text-ink">{name}</b>}<span>{new Date(d.day + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span><span>· sent {shortWhen(d.submitted_at)}{d.edited_at && ' · edited'}</span></p>
      <p className="mt-2 flex flex-wrap gap-1.5">{[...((s.calls || s.connected || s.demos) ? [['Calls', s.calls], ['Connected', s.connected], ['Demos', s.demos]] : []), ['Tasks done', s.tasks_done]].map(([l, n]) => <span key={l as string} className="rounded-full bg-tint px-2.5 py-0.5 text-xs font-semibold text-blue-text">{l} {n ?? 0}</span>)}</p>
      <dl className="mt-2 space-y-1.5 text-sm">
        <div><dt className="font-semibold">Done today</dt><dd className="whitespace-pre-line break-words">{d.done}</dd></div>
        {d.left_over && <div><dt className="font-semibold">Left / pending</dt><dd className="whitespace-pre-line break-words">{d.left_over}</dd></div>}
        {d.blocked && <div><dt className="font-semibold text-bad">Blocked / need help</dt><dd className="whitespace-pre-line break-words">{d.blocked}</dd></div>}
        {d.tomorrow && <div><dt className="font-semibold">Tomorrow</dt><dd className="whitespace-pre-line break-words">{d.tomorrow}</dd></div>}
      </dl>
    </article>
  )
}

export function PersonExtras({ u, today, updates, tasks, meetings, me, rows }: { u: U; today: Today; updates: Upd[]; tasks: T[]; meetings: { id: string; title: string; starts_at: string }[]; me: { id: string; role: string }; rows: { id: string; full_name: string; role: 'admin' | 'manager' | 'caller'; is_active: boolean }[] }) {
  const [menu, setMenu] = useState(false)
  const admin = me.role === 'admin'
  return (
    <>
      {(admin || u.id === me.id) && (
        <section className="card flex flex-wrap items-center gap-3 p-4">
          <MessageCircle size={20} className="text-[#25D366]" aria-hidden />
          <span className="min-w-0 flex-1"><span className="block text-sm text-muted">WhatsApp for work alerts</span><span className="font-medium">{u.whatsapp_number ? showPhone(u.whatsapp_number) : 'Not added: alerts stay in the CRM'}</span></span>
          {admin && u.id !== me.id && <button onClick={() => setMenu(true)} className={button('secondary', 'sm')}>Manage member</button>}
          {admin && u.id === me.id && <Link href="/settings/whatsapp" className={button('secondary', 'sm')}>WhatsApp settings</Link>}
        </section>
      )}
      {today && (
        <section><h2 className="mb-3 text-lg font-semibold">Today</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{[['Calls', today.calls], ['Connected', today.connected], ['Demos', today.demos], ['Tasks done', today.tasks_done], ['Overdue', today.overdue], ['Open leads', today.open_leads]].map(([l, n]) => <div key={l as string} className="card p-3 text-center"><p className={`text-2xl font-bold tabular-nums ${l === 'Overdue' && Number(n) > 0 ? 'text-bad' : ''}`}>{n}</p><p className="text-xs text-muted">{l}</p></div>)}</div>
        </section>
      )}
      {tasks.length > 0 && (
        <section><h2 className="mb-3 text-lg font-semibold">Open tasks</h2>
          <ul className="card divide-y divide-line">{tasks.map((t) => { const s = taskState(t as never); return <li key={t.id} className="flex flex-wrap items-center gap-2 p-3"><span className="min-w-0 flex-1 font-medium">{t.title}</span>{t.due_at && <span className="text-xs text-muted">{shortWhen(t.due_at)}</span>}<span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span></li> })}</ul>
        </section>
      )}
      {u.role !== 'admin' && (
        <section><div className="mb-3 flex items-center gap-2"><h2 className="mr-auto text-lg font-semibold">Daily updates</h2><Link href={`/updates?person=${u.id}`} className="text-sm font-semibold text-blue-text">See all</Link></div>
          {!updates.length ? <p className="card p-4 text-sm text-muted">No daily updates yet.</p> : <div className="space-y-3">{updates.slice(0, 3).map((d) => <UpdateCard key={d.id} d={d} />)}</div>}
        </section>
      )}
      {meetings.length > 0 && (
        <section><h2 className="mb-3 text-lg font-semibold">Meetings</h2>
          <ul className="card divide-y divide-line">{meetings.map((m) => <li key={m.id}><Link href={`/meetings/${m.id}`} className="flex min-h-12 items-center justify-between gap-2 px-4 hover:bg-tint/60"><span className="truncate font-medium">{m.title}</span><span className="shrink-0 text-xs text-muted">{m.starts_at && shortWhen(m.starts_at)}</span></Link></li>)}</ul>
        </section>
      )}
      {menu && <MemberMenu r={u} rows={rows} onClose={() => setMenu(false)} />}
    </>
  )
}
