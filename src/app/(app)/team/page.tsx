import { Users, X } from 'lucide-react'
import Link from 'next/link'
import { AddMember } from '@/components/member-admin'
import { Avatar, button, Empty, PageHead, Pill, RolePill, SamplePill } from '@/components/ui'
import { isToday, lastSeen } from '@/lib/format'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Member } from '@/lib/types'

export const metadata = { title: 'Team' }
const SHOW: Record<string, [string, (u: Member) => boolean]> = {
  manager: ['Managers', (u) => u.role === 'manager'],
  caller: ['Callers', (u) => u.role === 'caller'],
  today: ['Active today', (u) => isToday(u.last_seen_at)],
  never: ['Not logged in yet', (u) => !u.last_seen_at],
}

export default async function Page({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const me = await getMe()
  const { show } = await searchParams
  const { data } = await (await db()).from('users').select('*').order('full_name').returns<Member[]>()
  const all = data ?? []
  const active = all.filter((u) => u.is_active)
  const off = all.filter((u) => !u.is_active)
  const filter = show ? SHOW[show] : undefined
  const reports = (id: string) => active.filter((u) => u.manager_id === id).sort((a, b) => Number(a.role === 'caller') - Number(b.role === 'caller'))
  const tops = me.role === 'admin' ? active.filter((u) => u.role === 'admin') : [me]
  const groups = [...tops, ...active.filter((u) => u.role === 'manager' && !tops.includes(u) && u.id !== me.id)]

  return (
    <>
      <PageHead title="Team" sub={me.role === 'caller' ? 'You see your own profile here.' : `${active.length} active ${active.length === 1 ? 'person' : 'people'}`}>
        {me.role === 'admin' && <><Link href="/settings/users" className={button('secondary', 'sm')}>Manage</Link><AddMember bosses={all} /></>}
      </PageHead>
      {filter ? (
        <>
          <Link href="/team" className="mb-4 inline-flex h-11 items-center gap-2 rounded-full bg-tint px-4 text-sm font-semibold text-blue-text">{filter[0]} <X size={16} aria-label="Remove filter" /></Link>
          {active.some(filter[1])
            ? <ul className="card divide-y divide-line">{active.filter(filter[1]).map((u) => <Row key={u.id} u={u} />)}</ul>
            : <Empty icon={<Users size={24} />} title="No one here" text="Nobody matches this right now." action={{ href: '/team', label: 'See whole team' }} />}
        </>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {groups.map((lead) => {
            const under = reports(lead.id)
            return (
              <section key={lead.id} className={`card overflow-hidden ${lead.role === 'manager' && me.role === 'admin' ? 'max-lg:ml-4' : ''}`}>
                <div className="border-b border-line bg-tint/50"><Row u={lead} head /></div>
                {under.length ? <ul className="ml-6 border-l border-line">{under.map((u) => <Row key={u.id} u={u} />)}</ul>
                  : lead.role !== 'caller' && <p className="p-4 text-sm text-muted">No one reports to {lead.id === me.id ? 'you' : lead.full_name.split(' ')[0]} yet.</p>}
              </section>
            )
          })}
        </div>
      )}
      {off.length > 0 && !filter && (
        <details className="mt-6">
          <summary className="flex min-h-11 items-center font-semibold text-muted">Deactivated ({off.length})</summary>
          <ul className="card mt-2 divide-y divide-line">{off.map((u) => <Row key={u.id} u={u} />)}</ul>
        </details>
      )}
    </>
  )
}

function Row({ u, head = false }: { u: Member; head?: boolean }) {
  const Tag = head ? 'div' : 'li'
  const live = lastSeen(u.last_seen_at) === 'Active now'
  return (
    <Tag>
      <Link href={`/team/${u.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-tint/60">
        <span className="relative"><Avatar name={u.full_name} />{live && <span className="absolute bottom-0 right-0 size-3 rounded-full border-2 border-surface bg-ok" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words font-semibold leading-snug">{u.full_name}</span>
          <span className="block truncate text-sm text-muted">{u.is_active ? lastSeen(u.last_seen_at) : 'Login switched off'}{u.role === 'caller' && u.is_active && u.daily_call_target !== null && ` · ${u.daily_call_target} calls a day`}</span>
        </span>
        <span className="flex flex-col items-end gap-1">{u.is_active ? <RolePill role={u.role} /> : <Pill>Off</Pill>}{u.is_sample && <SamplePill />}</span>
      </Link>
    </Tag>
  )
}
