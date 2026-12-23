import { Brain, CalendarClock, Check, ChevronRight, ClipboardPen, Clock, Phone, Video } from 'lucide-react'
import Link from 'next/link'
import { Section, Stat } from '@/components/people-bits'
import { Announcements, ProgressBoard } from '@/components/workspace-client'
import { button, PageHead, Pill } from '@/components/ui'
import { linkGoogleServer } from '@/lib/google'
import { clock, isOpen, istNow, longDate } from '@/lib/format'
import { getMe } from '@/lib/session'
import { allRows } from '@/lib/rows'
import { db } from '@/lib/supabase'
import type { Member, WorkingHours } from '@/lib/types'
import { getAnnouncements, getDepts, getLines, getMyDepts, getProgress, getThresholds, postRights } from '@/lib/workspace-data'
import { CALL_STATE, chainOf, istDay, istTime, istWhen, topicLabel, type BoardTask, type FounderCall } from '@/lib/workspace'

export default async function Home() {
  const me = await getMe()
  const c = await db()
  const { data: setting } = await c.from('app_settings').select('value').eq('key', 'working_hours').single()
  const hours = setting?.value as WorkingHours | undefined
  const hour = istNow().hour
  const hello = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <>
      <PageHead title={`${hello}, ${me.full_name.split(' ')[0]}`} sub={longDate()}>
        {hours && <Pill tone={isOpen(hours) ? 'green' : 'grey'}><Clock size={13} /> {isOpen(hours) ? `Working till ${clock(hours.end)}` : `Closed now (${clock(hours.start)} to ${clock(hours.end)})`}</Pill>}
      </PageHead>
      {me.role === 'admin' ? <AdminHome me={me} /> : <MemberHome me={me} />}
    </>
  )
}

const dayStart = () => `${istDay()}T00:00:00+05:30`
const dayEnd = () => new Date(new Date(dayStart()).getTime() + 864e5).toISOString()

async function AdminHome({ me }: { me: Member }) {
  await linkGoogleServer()
  const c = await db()
  const [rows, depts, lines, th, rights, anns, leads, cl, adm, pend, fcalls, board, unanswered] = await Promise.all([
    getProgress(), getDepts(), getLines(), getThresholds(), postRights(me), getAnnouncements([], undefined, true),
    c.from('leads').select('id', { count: 'exact', head: true }).gte('created_at', dayStart()),
    allRows<{ outcome: string }>((a, z) => c.from('calls').select('outcome').gte('created_at', dayStart()).order('id').range(a, z)),
    c.from('activities').select('id', { count: 'exact', head: true }).eq('kind', 'stage').eq('meta->>to', 'enrolled').gte('created_at', dayStart()),
    c.from('tasks').select('id,title,submitted_at,assignee_id').eq('approval_status', 'pending').order('submitted_at').limit(4),
    c.from('founder_calls').select('*').in('status', ['pending', 'confirmed']).gte('ends_at', new Date().toISOString()).lt('starts_at', dayEnd()).order('starts_at').returns<FounderCall[]>(),
    c.rpc('team_board', {}),
    c.from('brain_questions').select('id', { count: 'exact', head: true }).eq('status', 'no_answer'),
  ])
  const { count: pendCount } = await c.from('tasks').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending')
  const connected = cl.filter((x) => !['no_answer', 'busy', 'switched_off', 'wrong_number'].includes(x.outcome)).length
  const overdue = rows.reduce((s, r) => s + r.overdue, 0)
  const missing = rows.filter((r) => r.update_missing).length
  const notYet = rows.filter((r) => r.role !== 'admin' && !r.update_today).length
  const blocked = ((board.data ?? []) as BoardTask[]).filter((t) => t.status === 'blocked')
  const name = Object.fromEntries(rows.map((r) => [r.id, r.full_name]))
  return (
    <div className="space-y-6">
      <div className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 lg:grid-cols-7 [&>*]:w-36 [&>*]:shrink-0 sm:[&>*]:w-auto">
        <Stat label="New leads today" value={leads.count ?? 0} href="/leads" />
        <Stat label="Calls" value={cl.length} href="/reports" />
        <Stat label="Connected" value={connected} href="/reports" />
        <Stat label="Demos booked" value={cl.filter((x) => x.outcome === 'demo_booked').length} href="/reports" />
        <Stat label="Admissions" value={adm.count ?? 0} href="/reports" />
        <Stat label="Tasks overdue" value={overdue} tone={overdue ? 'bad' : undefined} href="/people?tab=progress" />
        <Stat label="Updates missing" value={missing || notYet} tone={missing ? 'bad' : undefined} sub={missing ? 'after the deadline' : 'not yet today'} href="/updates" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Section title="Everyone’s progress today" action={<Link href="/people?tab=progress" className={button('ghost', 'sm')}>Full dashboard <ChevronRight size={16} /></Link>}>
          <ProgressBoard rows={rows} depts={depts} lines={lines} me={me} range="today" compact thresholds={th} />
        </Section>
        <div className="space-y-6">
          <Section title="Review queue" action={<Link href="/tasks/review" className={button('ghost', 'sm')}>Open <ChevronRight size={16} /></Link>}>
            {pend.data?.length ? <ul className="card divide-y divide-line">{pend.data.map((t) => <li key={t.id}><Link href="/tasks/review" className="block px-4 py-3 hover:bg-tint/60"><span className="block truncate font-medium">{t.title}</span><span className="text-xs text-muted">For {name[t.assignee_id] ?? 'team'}</span></Link></li>)}
              {(pendCount ?? 0) > 4 && <li className="px-4 py-2.5 text-sm text-muted">+{(pendCount ?? 0) - 4} more</li>}</ul>
              : <p className="card flex items-center gap-2 p-4 text-sm text-muted"><Check size={18} className="text-ok" /> Nothing waiting for your review.</p>}
          </Section>
          <Section title="Founder calls today" action={<Link href="/schedule" className={button('ghost', 'sm')}>Schedule <ChevronRight size={16} /></Link>}>
            {fcalls.data?.length ? <ul className="card divide-y divide-line">{fcalls.data.map((f) => (
              <li key={f.id}><Link href={`/schedule?call=${f.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-tint/60"><span className="w-16 shrink-0 font-semibold tabular-nums">{istTime(f.starts_at)}</span><span className="min-w-0 flex-1"><span className="block truncate font-medium">{name[f.member_id] ?? 'Team member'}</span><span className="block truncate text-xs text-muted">{topicLabel(f.topic_type)} · {f.agenda}</span></span>{f.status === 'pending' && <Pill tone="amber">Approve</Pill>}</Link></li>))}</ul>
              : <p className="card p-4 text-sm text-muted">No calls booked for today.</p>}
          </Section>
          <Section title="Blocked">
            {blocked.length ? <ul className="card divide-y divide-line">{blocked.slice(0, 5).map((t) => <li key={t.id}><Link href={`/tasks?task=${t.id}`} className="block px-4 py-3 hover:bg-tint/60"><span className="block truncate font-medium">{t.title}</span><span className="block truncate text-xs text-bad">{t.assignee_name}{t.block_reason ? `: ${t.block_reason}` : ''}</span></Link></li>)}</ul>
              : <p className="card flex items-center gap-2 p-4 text-sm text-muted"><Check size={18} className="text-ok" /> Nobody is blocked.</p>}
          </Section>
          <Link href="/brain?tab=questions" className="card flex min-h-14 items-center gap-3 px-4 hover:border-blue"><Brain size={20} className="text-blue-text" /><span className="flex-1 font-medium">Unanswered Brain questions</span><b className={`tabular-nums ${unanswered.count ? 'text-warn' : 'text-muted'}`}>{unanswered.count ?? 0}</b><ChevronRight size={18} className="text-muted" /></Link>
          <Announcements list={anns} depts={depts} me={me} canPostAll={rights.all} postDepts={rights.depts} />
        </div>
      </div>
    </div>
  )
}

async function MemberHome({ me }: { me: Member }) {
  const c = await db()
  const mine = await getMyDepts(me.id)
  const myDepts = mine.map((m) => m.department_id)
  const [depts, rights, anns, week, lines, tasks, meets, fcall, upd, queue, everCall] = await Promise.all([
    getDepts(), postRights(me), getAnnouncements(myDepts), getProgress('week'), getLines(),
    c.from('tasks').select('id,title,due_at,status,priority').eq('assignee_id', me.id).in('approval_status', ['not_required', 'approved']).in('status', ['todo', 'in_progress', 'blocked']).lt('due_at', dayEnd()).order('due_at').limit(8),
    c.from('meeting_attendees').select('meetings(id,title,starts_at,status)').eq('user_id', me.id).limit(40),
    c.from('founder_calls').select('*').eq('member_id', me.id).in('status', ['pending', 'confirmed']).gte('ends_at', new Date().toISOString()).order('starts_at').limit(1).returns<FounderCall[]>(),
    c.from('daily_updates').select('submitted_at').eq('user_id', me.id).eq('day', istDay()).maybeSingle(),
    me.role === 'manager' || myDepts.includes('calling') || !myDepts.length ? c.rpc('call_queue', { p_filter: 'all' }).select('id, next_follow_up_at') : Promise.resolve({ data: null }),
    c.from('founder_calls').select('id', { count: 'exact', head: true }).eq('member_id', me.id),
  ])
  const today = ((meets.data ?? []) as unknown as { meetings: { id: string; title: string; starts_at: string | null; status: string } | null }[]).map((m) => m.meetings)
    .filter((m): m is { id: string; title: string; starts_at: string; status: string } => Boolean(m?.starts_at && m.status !== 'cancelled' && m.starts_at >= dayStart() && m.starts_at < dayEnd()))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const t = tasks.data ?? []
  const late = t.filter((x) => x.due_at && new Date(x.due_at) < new Date())
  const call = fcall.data?.[0]
  const isNew = Date.now() - new Date(me.created_at).getTime() < 14 * 864e5 && !(everCall.count ?? 0)
  const own = week.find((p) => p.id === me.id)
  const perDept = depts.filter((d) => d.status !== 'planned').map((d) => {
    const ppl = week.filter((p) => p.departments.includes(d.id))
    const due = ppl.reduce((s, p) => s + p.due_so_far, 0), done = ppl.reduce((s, p) => s + p.done_of_due, 0)
    return { d, people: ppl.length, done: ppl.reduce((s, p) => s + p.done, 0), pct: due ? Math.round((100 * done) / due) : null }
  }).filter((x) => x.people > 0)
  const team = me.role === 'manager' ? chainOf(lines, me.id) : null
  const [th, today_rows] = team ? await Promise.all([getThresholds(), getProgress()]) : [null, null]
  return (
    <div className="space-y-6">
      {isNew && <Link href="/schedule?book=1" className="flex min-h-14 items-center gap-3 rounded-xl bg-tint px-4 py-3 text-blue-text"><CalendarClock size={22} /><span className="flex-1"><b>Welcome to NaukriSala!</b> Book a short intro call with Abhigyan.</span><ChevronRight size={18} /></Link>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Section title="My day" action={<Link href="/tasks" className={button('ghost', 'sm')}>All tasks <ChevronRight size={16} /></Link>}>
            <div className="card divide-y divide-line">
              {t.length ? t.map((x) => (
                <Link key={x.id} href={`/tasks?task=${x.id}`} className={`flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-tint/60 ${x.due_at && new Date(x.due_at) < new Date() ? 'border-l-4 border-l-bad' : ''}`}>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.title}</span><span className={`text-xs ${x.due_at && new Date(x.due_at) < new Date() ? 'font-semibold text-bad' : 'text-muted'}`}>{x.due_at && new Date(x.due_at) < new Date() ? 'Overdue · ' : 'Due '}{x.due_at ? istWhen(x.due_at) : ''}{x.status === 'blocked' ? ' · Blocked' : x.status === 'in_progress' ? ' · In progress' : ''}</span></span>
                  <span className="text-sm font-semibold text-blue-text">Update</span>
                </Link>)) : <p className="flex items-center gap-2 p-4 text-sm text-muted"><Check size={18} className="text-ok" /> No tasks due today.</p>}
              {today.map((m) => <Link key={m.id} href={`/meetings/${m.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-tint/60"><Video size={18} className="text-blue-text" /><span className="min-w-0 flex-1 truncate font-medium">{m.title}</span><span className="text-sm tabular-nums text-muted">{istTime(m.starts_at)}</span></Link>)}
              {call && <Link href={`/schedule?call=${call.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-tint/60"><CalendarClock size={18} className="text-blue-text" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">Call with Abhigyan</span><span className="text-xs text-muted">{istWhen(call.starts_at)} · {CALL_STATE[call.status].label}</span></span></Link>}
            </div>
            {late.length > 0 && <p className="mt-2 text-sm font-semibold text-bad">{late.length} overdue. Update or ask for help.</p>}
          </Section>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Link href="/updates" className={`card flex min-h-20 flex-col justify-center gap-1 p-3.5 hover:border-blue ${upd.data ? '' : 'border-blue'}`}><ClipboardPen size={20} className="text-blue-text" /><span className="text-sm font-semibold">{upd.data ? `Update sent ✓ ${istTime(upd.data.submitted_at)}` : 'Send daily update'}</span></Link>
            <Link href="/schedule?book=1" className="card flex min-h-20 flex-col justify-center gap-1 p-3.5 hover:border-blue"><CalendarClock size={20} className="text-blue-text" /><span className="text-sm font-semibold">Book call with Abhigyan</span></Link>
            <Link href="/brain" className="card flex min-h-20 flex-col justify-center gap-1 p-3.5 hover:border-blue"><Brain size={20} className="text-blue-text" /><span className="text-sm font-semibold">Ask Brain</span></Link>
            {queue.data ? <Link href="/call" className="card flex min-h-20 flex-col justify-center gap-1 p-3.5 hover:border-blue"><Phone size={20} className="text-blue-text" /><span className="text-sm font-semibold">{(queue.data as unknown[]).length} {(queue.data as unknown[]).length === 1 ? "lead" : "leads"} to call</span></Link>
              : <Link href={`/team/${me.id}`} className="card flex min-h-20 flex-col justify-center gap-1 p-3.5 hover:border-blue"><Check size={20} className="text-blue-text" /><span className="text-sm font-semibold">My progress</span></Link>}
          </div>
          {team && th && today_rows && <Section title="My team today" action={<Link href="/people?tab=progress" className={button('ghost', 'sm')}>Progress <ChevronRight size={16} /></Link>}>
            <ProgressBoard rows={today_rows.filter((r) => team.has(r.id))} depts={depts} lines={lines} me={me} range="today" compact thresholds={th} /></Section>}
          {me.role === 'manager' ? <Section title="Team progress this week" action={<Link href="/departments" className={button('ghost', 'sm')}>Departments <ChevronRight size={16} /></Link>}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{perDept.map(({ d, done, pct, people }) => (
                <Link key={d.id} href={`/departments/${d.id}`} className="card block p-3.5 hover:border-blue">
                  <span className="flex items-center gap-2 text-sm font-semibold"><span aria-hidden className="size-2.5 rounded-full" style={{ background: d.colour }} /><span className="truncate">{d.short}</span></span>
                  <span className="mt-1 block text-2xl font-bold tabular-nums">{pct == null ? '—' : `${pct}%`}</span>
                  <span className="block text-xs text-muted">{done} done · {people} {people === 1 ? 'person' : 'people'}</span>
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-blue" style={{ width: `${pct ?? 0}%` }} /></span>
                </Link>))}</div>
            </Section>
            : <Section title="My progress this week" action={<Link href={`/team/${me.id}`} className={button('ghost', 'sm')}>Details <ChevronRight size={16} /></Link>}>
              <Link href={`/team/${me.id}`} className="card block p-4 hover:border-blue">
                <span className="flex items-baseline justify-between gap-2"><b className="text-3xl tabular-nums">{own?.pct == null ? '—' : `${own.pct}%`}</b><span className="text-sm text-muted">{own?.due_so_far ? `${own.done_of_due} of ${own.due_so_far} due tasks done` : 'Nothing due yet this week'}</span></span>
                <span className="mt-2 block h-2 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-blue" style={{ width: `${own?.pct ?? 0}%` }} /></span>
                <span className="mt-3 grid grid-cols-4 gap-2 text-center">{([['Done', own?.done ?? 0, ''], ['In progress', own?.in_progress ?? 0, ''], ['Overdue', own?.overdue ?? 0, own?.overdue ? 'text-bad' : ''], ['Update streak', own?.streak ?? 0, '']] as const).map(([l, n, cls]) => <span key={l}><b className={`block text-xl tabular-nums ${cls}`}>{n}</b><span className="block text-xs text-muted">{l}</span></span>)}</span>
              </Link>
            </Section>}
        </div>
        <Announcements list={anns} depts={depts} me={me} canPostAll={rights.all} postDepts={rights.depts} />
      </div>
    </div>
  )
}
