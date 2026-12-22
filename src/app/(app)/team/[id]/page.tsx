import { ChevronLeft, Mail, MessageCircle, Phone } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AuditList, type AuditRow } from '@/components/audit-list'
import { MemberActions } from '@/components/member-admin'
import { Avatar, button, Pill, RolePill, SamplePill } from '@/components/ui'
import { dateTime, lastSeen, showPhone, showLogin } from '@/lib/format'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Member } from '@/lib/types'

export const metadata: Metadata = { title: 'Team member' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const me = await getMe()
  const client = await db()
  const [{ data }, { data: history }, { data: boss }] = await Promise.all([
    client.from('users').select('*').order('full_name').returns<Member[]>(),
    client.from('audit_log').select('*').eq('entity_type', 'user').eq('entity_id', id).order('id', { ascending: false }).limit(20).returns<AuditRow[]>(),
    client.rpc('my_manager').maybeSingle<{ full_name: string }>(),
  ])
  const all = data ?? []
  const u = all.find((x) => x.id === id)
  if (!u) notFound()
  const manager = all.find((x) => x.id === u.manager_id)
  const under = all.filter((x) => x.manager_id === u.id && x.is_active)
  const targets = [['Calls', u.daily_call_target], ['Connects', u.daily_connect_target], ['Demos', u.daily_demo_target], ['Tasks', u.daily_task_target]] as const

  return (
    <div className="space-y-5">
      <Link href="/team" className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text"><ChevronLeft size={18} /> Team</Link>
      <section className="card p-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={u.full_name} size={60} />
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-xl font-bold tracking-tight sm:text-2xl">{u.full_name}</h1>
            <div className="mt-1.5 flex flex-wrap gap-1.5"><RolePill role={u.role} />{!u.is_active && <Pill tone="red">Deactivated</Pill>}{u.is_sample && <SamplePill />}</div>
          </div>
        </div>
        <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-muted">Reports to</dt><dd className="mt-0.5 font-medium">{manager ? <Link className="text-blue-text underline-offset-2 hover:underline" href={`/team/${manager.id}`}>{manager.full_name}</Link> : u.id === me.id && boss ? boss.full_name : u.role === 'admin' ? 'No one (Admin)' : 'Not shown'}</dd></div>
          <div><dt className="text-muted">Last active</dt><dd className="mt-0.5 font-medium">{lastSeen(u.last_seen_at)}</dd></div>
          <div><dt className="text-muted">Added</dt><dd className="mt-0.5 font-medium">{dateTime(u.created_at)}</dd></div>
          <div className="min-w-0"><dt className="text-muted">{u.has_real_email ? 'Email' : 'Username'}</dt><dd className="mt-0.5 break-all font-medium">{showLogin(u.email)}</dd></div>
        </dl>
        {u.id !== me.id && (
          <div className="mt-5 flex flex-wrap gap-2">
            {u.phone && <><a href={`tel:${u.phone}`} className={button('secondary', 'sm')}><Phone size={18} /> {showPhone(u.phone)}</a><a href={`https://wa.me/${u.phone.slice(1)}`} target="_blank" rel="noreferrer" className={button('secondary', 'sm')}><MessageCircle size={18} /> WhatsApp</a></>}
            {u.has_real_email && <a href={`mailto:${u.email}`} className={button('secondary', 'sm')}><Mail size={18} /> Email</a>}
          </div>
        )}
        {me.role === 'admin' && <div className="mt-4 border-t border-line pt-4"><MemberActions member={u} bosses={all} isMe={u.id === me.id} /></div>}
      </section>
      {u.role !== 'admin' && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Daily targets</h2>
          <div className="grid grid-cols-4 gap-2 sm:gap-3">{targets.map(([l, n]) => <div key={l} className="card p-3 text-center sm:p-4"><p className="text-2xl font-bold tabular-nums">{n ?? '—'}</p><p className="text-xs text-muted sm:text-sm">{l}</p></div>)}</div>
        </section>
      )}
      {under.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">{u.id === me.id ? 'Reports to me' : `Reports to ${u.full_name.split(' ')[0]}`}</h2>
          <ul className="card divide-y divide-line">{under.map((x) => <li key={x.id}><Link href={`/team/${x.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-tint/60"><Avatar name={x.full_name} /><span className="min-w-0 flex-1 truncate font-medium">{x.full_name}</span><RolePill role={x.role} /></Link></li>)}</ul>
        </section>
      )}
      {me.role === 'admin' && history && history.length > 0 && (
        <section><h2 className="mb-3 text-lg font-semibold">Account history</h2><AuditList rows={history} names={Object.fromEntries(all.map((x) => [x.id, x.full_name]))} /></section>
      )}
    </div>
  )
}
