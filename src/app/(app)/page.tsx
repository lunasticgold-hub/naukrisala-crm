import { Check, ChevronRight, Circle, Clock } from 'lucide-react'
import Link from 'next/link'
import { Avatar, PageHead, Pill, RolePill, SamplePill } from '@/components/ui'
import { clock, isOpen, istNow, isToday, lastSeen, longDate } from '@/lib/format'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import { ROLE_LABEL, type Member, type WorkingHours } from '@/lib/types'

export default async function Home() {
  const me = await getMe()
  const client = await db()
  const [{ data: rows }, { data: setting }, { data: boss }] = await Promise.all([
    client.from('users').select('*').eq('is_active', true).order('full_name').returns<Member[]>(),
    client.from('app_settings').select('value').eq('key', 'working_hours').single(),
    client.rpc('my_manager').maybeSingle<{ full_name: string; role: Member['role'] }>(),
  ])
  const team = (rows ?? []).filter((u) => u.id !== me.id)
  const hours = setting?.value as WorkingHours | undefined
  const hour = istNow().hour
  const hello = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <>
      <PageHead title={`${hello}, ${me.full_name.split(' ')[0]}`} sub={longDate()}>
        {hours && <Pill tone={isOpen(hours) ? 'green' : 'grey'}><Clock size={13} /> {isOpen(hours) ? `Working till ${clock(hours.end)}` : `Closed now (${clock(hours.start)} to ${clock(hours.end)})`}</Pill>}
      </PageHead>
      {me.role === 'caller' ? <CallerHome me={me} boss={boss} /> : <TeamHome me={me} team={team} />}
    </>
  )
}

function CallerHome({ me, boss }: { me: Member; boss: { full_name: string; role: Member['role'] } | null }) {
  const targets = [['Calls', me.daily_call_target], ['Connects', me.daily_connect_target], ['Demos', me.daily_demo_target], ['Tasks', me.daily_task_target]] as const
  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-3 text-lg font-semibold">My daily targets</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {targets.map(([l, n]) => <div key={l} className="card p-4"><p className="text-sm text-muted">{l}</p><p className="mt-1 text-3xl font-bold tabular-nums">{n ?? '—'}</p></div>)}
        </div>
      </section>
      {boss && <section className="card flex items-center gap-3 p-4"><Avatar name={boss.full_name} /><div><p className="text-sm text-muted">You report to</p><p className="font-semibold">{boss.full_name}, {ROLE_LABEL[boss.role]}</p></div></section>}
    </div>
  )
}

function TeamHome({ me, team }: { me: Member; team: Member[] }) {
  const managers = team.filter((u) => u.role === 'manager')
  const callers = team.filter((u) => u.role === 'caller')
  const never = team.filter((u) => !u.last_seen_at)
  const cards = [
    { label: me.role === 'admin' ? 'People in CRM' : 'My team', n: team.length + (me.role === 'admin' ? 1 : 0), href: '/team' },
    ...(me.role === 'admin' ? [{ label: 'Managers', n: managers.length, href: '/team?show=manager' }] : []),
    { label: 'Callers', n: callers.length, href: '/team?show=caller' },
    { label: 'Active today', n: team.filter((u) => isToday(u.last_seen_at)).length + (me.role === 'admin' ? 1 : 0), href: '/team?show=today' },
  ]
  const real = (list: Member[]) => list.some((u) => !u.is_sample)
  const steps = [
    { done: real(managers), label: 'Add your Manager', href: '/settings/users?add=1' },
    { done: real(callers), label: 'Add your Callers', href: '/settings/users?add=1' },
    { done: real(team) && !never.some((u) => !u.is_sample), label: 'Everyone has logged in once', href: '/team?show=never' },
  ]
  return (
    <div className="space-y-6">
      <div className={`grid grid-cols-2 gap-3 ${cards.length === 4 ? 'lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {cards.map((c) => <Link key={c.label} href={c.href} className="card p-4 transition-colors hover:border-blue"><p className="text-sm text-muted">{c.label}</p><p className="mt-1 text-3xl font-bold tabular-nums">{c.n}</p></Link>)}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {me.role === 'admin' && steps.some((s) => !s.done) && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">Finish team setup</h2>
            <ul className="card divide-y divide-line">
              {steps.map((s) => (
                <li key={s.label}>
                  <Link href={s.href} className="flex min-h-14 items-center gap-3 px-4 hover:bg-tint/60">
                    {s.done ? <Check size={20} className="text-ok" aria-label="Done" /> : <Circle size={20} className="text-muted" aria-label="To do" />}
                    <span className={`flex-1 font-medium ${s.done ? 'text-muted line-through' : ''}`}>{s.label}</span><ChevronRight size={18} className="text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h2 className="mb-3 text-lg font-semibold">{me.role === 'admin' ? 'Team activity' : 'My team'}</h2>
          {team.length ? (
            <ul className="card divide-y divide-line">
              {[...team].sort((a, b) => (b.last_seen_at ?? '').localeCompare(a.last_seen_at ?? '')).slice(0, 8).map((u) => (
                <li key={u.id}>
                  <Link href={`/team/${u.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-tint/60">
                    <Avatar name={u.full_name} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{u.full_name}</span><span className="block text-sm text-muted">{lastSeen(u.last_seen_at)}</span></span>
                    {u.is_sample ? <SamplePill /> : <RolePill role={u.role} />}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="card p-5 text-sm text-muted">{me.role === 'admin' ? 'No one else is here yet. Add your Manager first, then your Callers.' : 'No one reports to you yet. Your Admin adds team members.'}</p>}
        </section>
      </div>
    </div>
  )
}
