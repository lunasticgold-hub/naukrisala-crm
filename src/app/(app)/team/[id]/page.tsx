import { BookOpen, CalendarClock, ChevronLeft, Mail, MessageCircle, Phone, Settings2 } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AuditList, type AuditRow } from '@/components/audit-list'
import { BossOnly } from '@/components/boss-only'
import { MemberActions } from '@/components/member-admin'
import { DeptChip, RagPill, Ring, Section, toneFor } from '@/components/people-bits'
import { Feedback, Goals, WhatsAppRow } from '@/components/person-client'
import { UpdateCard } from '@/components/person-extras'
import { Avatar, button, Pill, RolePill, SamplePill } from '@/components/ui'
import { dateTime, lastSeen, showLogin, showPhone } from '@/lib/format'
import { shortWhen, taskState } from '@/lib/leads'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Member } from '@/lib/types'
import { getDepts, getThresholds, rangeDates } from '@/lib/workspace-data'
import { CALL_STATE, istWhen, weekRange, type BoardTask, type Card, type Event, type FounderCall, type Goal, type Kpi, type Progress } from '@/lib/workspace'

export const metadata: Metadata = { title: 'Person' }
const CAL: Record<string, string> = { on_time: 'bg-ok', late: 'bg-warn', missing: 'bg-bad', sunday: 'bg-line', away: 'bg-line', before: 'bg-transparent border border-dashed border-line', not_yet: 'bg-surface border border-line' }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const me = await getMe()
  const boss = me.role !== 'caller'
  if (!boss && id !== me.id) return <BossOnly me={me} />
  const c = await db()
  const { data: card } = await c.rpc('person_card', { p_id: id })
  const u = card as Card | null
  if (!u) notFound()
  const full = me.role === 'admin' || u.id === me.id || u.can_manage
  const wk = rangeDates('week'), td = rangeDates()
  const [today, week, depts, th, cal, kpis, goals, events, brain, fb, ups, tasksFull, board, calls, meets, row, history, all, founder] = await Promise.all([
    c.rpc('team_progress', { p_from: td.from, p_to: td.to }), c.rpc('team_progress', { p_from: wk.from, p_to: wk.to }), getDepts(), getThresholds(),
    c.rpc('update_calendar', { p_user: id, p_days: 28 }),
    c.rpc('department_kpis', { p_dept: null, p_from: weekRange().from, p_to: wk.to, p_user: id }),
    c.rpc('goals_list', { p_user: id }),
    c.from('activity_events').select('*').or(`person_id.eq.${id},actor_id.eq.${id}`).order('id', { ascending: false }).limit(25),
    c.from('brain_pages').select('id,title,updated_at').eq('owner_id', id).eq('status', 'published').order('updated_at', { ascending: false }).limit(8),
    c.from('person_feedback').select('*').eq('user_id', id).order('id', { ascending: false }).limit(20),
    c.from('daily_updates').select('*').eq('user_id', id).order('day', { ascending: false }).limit(5),
    full ? c.from('tasks').select('id,title,due_at,status,approval_status,completed_at,progress_percent,is_private').eq('assignee_id', id).in('approval_status', ['not_required', 'approved']).neq('status', 'cancelled').order('due_at', { nullsFirst: false }).limit(200) : Promise.resolve({ data: null }),
    full ? Promise.resolve({ data: null }) : c.rpc('team_board', { p_person: id, p_days: 7 }),
    c.from('founder_calls').select('*').eq('member_id', id).order('starts_at', { ascending: false }).limit(10).returns<FounderCall[]>(),
    full ? c.from('meeting_attendees').select('meetings(id,title,starts_at,status)').eq('user_id', id).limit(30) : Promise.resolve({ data: null }),
    me.role === 'admin' ? c.from('users').select('*').eq('id', id).maybeSingle<Member>() : Promise.resolve({ data: null }),
    me.role === 'admin' ? c.from('audit_log').select('*').eq('entity_type', 'user').eq('entity_id', id).order('id', { ascending: false }).limit(20).returns<AuditRow[]>() : Promise.resolve({ data: null }),
    me.role === 'admin' ? c.from('users').select('*').order('full_name').returns<Member[]>() : Promise.resolve({ data: null }),
    c.rpc('founder_public'),
  ])
  const t = ((today.data ?? []) as Progress[]).find((x) => x.id === id), w = ((week.data ?? []) as Progress[]).find((x) => x.id === id)
  const gl = (goals.data ?? []) as Goal[]
  const deptGoals = (await Promise.all(u.departments.map((d) => c.rpc('goals_list', { p_department: d.id })))).flatMap((r) => (r.data ?? []) as Goal[]).filter((g) => !g.user_id)
  const goalPct = gl.length ? Math.round(gl.reduce((s, g) => s + Math.min(100, g.pct), 0) / gl.length) : null
  type TRow = { id: string; title: string; due_at: string | null; status: string; completed_at: string | null; progress_percent: number; approval_status?: string; is_private?: boolean }
  const list: TRow[] = (tasksFull.data as TRow[] | null) ?? ((board.data ?? []) as BoardTask[]).map((b) => ({ id: b.id, title: b.title, due_at: b.due_at, status: b.status, completed_at: b.completed_at, progress_percent: b.progress_percent }))
  const now = Date.now()
  const open = (x: TRow) => ['todo', 'in_progress', 'blocked', 'submitted'].includes(x.status)
  const groups: [string, TRow[], string][] = [
    ['Overdue', list.filter((x) => open(x) && x.due_at && new Date(x.due_at).getTime() < now), 'text-bad'],
    ['In progress', list.filter((x) => (x.status === 'in_progress' || x.status === 'blocked' || x.status === 'submitted') && !(x.due_at && new Date(x.due_at).getTime() < now)), 'text-warn'],
    ['Not started', list.filter((x) => x.status === 'todo' && !(x.due_at && new Date(x.due_at).getTime() < now)), 'text-blue-text'],
    ['Done (7 days)', list.filter((x) => x.status === 'completed' && x.completed_at && now - new Date(x.completed_at).getTime() < 7 * 864e5), 'text-ok'],
  ]
  const dmap = Object.fromEntries(depts.map((d) => [d.id, d]))
  const fs = founder.data as { founder_id: string } | null
  const isFounder = fs?.founder_id === id
  const meets_ = ((meets.data ?? []) as unknown as { meetings: { id: string; title: string; starts_at: string | null; status: string } | null }[]).map((m) => m.meetings).filter((m): m is { id: string; title: string; starts_at: string | null; status: string } => Boolean(m)).sort((a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? '')).slice(0, 6)
  const isCalling = u.departments.some((d) => d.id === 'calling') || (u.role === 'caller' && !u.departments.length)
  const away = u.away_from && new Date().toISOString().slice(0, 10) >= u.away_from && new Date().toISOString().slice(0, 10) <= (u.away_until ?? u.away_from)

  return (
    <div className="space-y-6">
      <Link href={boss ? '/people' : '/'} className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text"><ChevronLeft size={18} /> {boss ? 'People' : 'Home'}</Link>
      <section className="card p-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={u.full_name} size={64} />
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-xl font-bold tracking-tight sm:text-2xl">{boss ? u.full_name : 'My progress'}</h1>
            {!boss && <p className="font-medium">{u.full_name}</p>}
            {u.title && <p className="text-muted">{u.title}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5"><RolePill role={u.role} />{u.departments.map((d) => <DeptChip key={d.id} d={d} />)}{t && <RagPill rag={t.rag} reason={t.rag_reason} />}{away && <Pill tone="grey">Away till {u.away_until ?? u.away_from}</Pill>}{!u.is_active && <Pill tone="red">Deactivated</Pill>}{u.is_sample && <SamplePill />}</div>
          </div>
        </div>
        <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-muted">Reports to</dt><dd className="mt-0.5 font-medium">{u.managers.length ? u.managers.map((m, i) => <span key={m.id}>{i > 0 && (m.type === 'dotted' ? ' · coordinates with ' : ' + ')}{boss ? <Link href={`/team/${m.id}`} className="text-blue-text underline-offset-2 hover:underline">{m.name}</Link> : m.name}</span>) : 'No one (Founder)'}{u.managers.filter((m) => m.type === 'solid').length > 1 && <span className="ml-1 text-xs font-semibold text-violet-700 dark:text-violet-300">(dual)</span>}</dd></div>
          <div><dt className="text-muted">Joined</dt><dd className="mt-0.5 font-medium">{dateTime(u.joined).split(',')[0]}</dd></div>
          <div><dt className="text-muted">Last active</dt><dd className="mt-0.5 font-medium">{lastSeen(u.last_seen_at)}</dd></div>
          {u.contact && <div className="min-w-0"><dt className="text-muted">{u.contact.has_real_email ? 'Email' : 'Username'}</dt><dd className="mt-0.5 break-all font-medium">{showLogin(u.contact.email)}</dd></div>}
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          {isFounder && u.id !== me.id && <Link href="/schedule?book=1" className={button('primary', 'sm')}><CalendarClock size={18} /> Book a call</Link>}
          {u.id !== me.id && u.contact?.phone && <><a href={`tel:${u.contact.phone}`} className={button('secondary', 'sm')}><Phone size={18} /> {showPhone(u.contact.phone)}</a><a href={`https://wa.me/${u.contact.phone.slice(1)}`} target="_blank" rel="noreferrer" className={button('secondary', 'sm')}><MessageCircle size={18} /> WhatsApp</a></>}
          {u.id !== me.id && u.contact?.has_real_email && <a href={`mailto:${u.contact.email}`} className={button('secondary', 'sm')}><Mail size={18} /> Email</a>}
          {me.role === 'admin' && <Link href={`/settings/organisation?person=${u.id}`} className={button('secondary', 'sm')}><Settings2 size={18} /> Title, departments, lines</Link>}
        </div>
        {me.role === 'admin' && row.data && <div className="mt-4 border-t border-line pt-4"><MemberActions member={row.data} bosses={all.data ?? []} isMe={u.id === me.id} /></div>}
      </section>
      {(me.role === 'admin' || u.id === me.id) && u.contact && <WhatsAppRow u={{ id: u.id, full_name: u.full_name, is_active: u.is_active, whatsapp: u.contact.whatsapp }} me={me} rows={(all.data ?? []).filter((x) => x.is_active).map((x) => ({ id: x.id, full_name: x.full_name, role: x.role, is_active: x.is_active }))} />}

      <section className="card grid grid-cols-3 gap-2 p-4 sm:p-5">
        <Ring pct={t?.pct ?? null} label="Today" sub={t ? `${t.done_of_due}/${t.due_so_far} due done` : ''} tone={toneFor(t?.pct ?? null, th.green_pct, th.amber_pct)} />
        <Ring pct={w?.pct ?? null} label="This week" sub={w ? `${w.done} done` : ''} tone={toneFor(w?.pct ?? null, th.green_pct, th.amber_pct)} />
        <Ring pct={goalPct} label="Goals" sub={gl.length ? `${gl.length} active` : 'none set'} tone={toneFor(goalPct, th.green_pct, th.amber_pct)} />
      </section>
      {t && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[['Overdue', t.overdue, t.overdue ? 'text-bad' : ''], ['Blocked', t.blocked, t.blocked ? 'text-bad' : ''], ['Workload', t.workload, t.workload > th.overloaded ? 'text-bad' : ''], ['Update streak', `${t.streak} days`, '']].map(([l, n, cls]) => <div key={l as string} className="card p-3 text-center"><p className={`text-xl font-bold tabular-nums ${cls}`}>{n}</p><p className="text-xs text-muted">{l}{l === 'Workload' && t.workload > th.overloaded ? ' (overloaded)' : ''}</p></div>)}</div>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Section title="Tasks">
          {!full && <p className="mb-2 text-xs text-muted">Titles and status only. Private work is not shown.</p>}
          <div className="space-y-3">{groups.map(([label, items, cls]) => (
            <details key={label} open={label !== 'Done (7 days)' && items.length > 0} className="card">
              <summary className="flex min-h-12 items-center justify-between px-4 font-semibold"><span>{label}</span><span className={`tabular-nums ${items.length ? cls : 'text-muted'}`}>{items.length}</span></summary>
              {items.length > 0 && <ul className="divide-y divide-line border-t border-line">{items.slice(0, 15).map((x) => { const s = taskState({ status: x.status as never, approval_status: (x.approval_status ?? 'not_required') as never }); return (
                <li key={x.id}>{full ? <Link href={`/tasks?task=${x.id}`} className="flex flex-wrap items-center gap-2 px-4 py-2.5 hover:bg-tint/60"><span className="min-w-0 flex-1 text-sm font-medium">{x.title}</span>{x.due_at && <span className="text-xs text-muted">{shortWhen(x.due_at)}</span>}<span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span></Link>
                  : <span className="flex flex-wrap items-center gap-2 px-4 py-2.5"><span className="min-w-0 flex-1 text-sm font-medium">{x.title}</span><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span></span>}</li>) })}</ul>}
            </details>))}</div>
        </Section>
        <div className="space-y-6">
          {u.role !== 'admin' && <Section title="Daily updates" action={full ? <Link href={`/updates?person=${u.id}`} className="text-sm font-semibold text-blue-text">See all</Link> : undefined}>
            <div className="card p-4">
              <ol className="grid grid-cols-7 gap-1.5" aria-label="Daily update calendar, last 4 weeks">{((cal.data ?? []) as { day: string; state: string }[]).map((d) => <li key={d.day} title={`${d.day}: ${d.state.replace('_', ' ')}`} className={`aspect-square rounded ${CAL[d.state] ?? 'bg-line'}`}><span className="sr-only">{d.day} {d.state}</span></li>)}</ol>
              <p className="mt-2 flex flex-wrap gap-3 text-xs text-muted"><span className="flex items-center gap-1"><span className="size-2.5 rounded bg-ok" /> On time</span><span className="flex items-center gap-1"><span className="size-2.5 rounded bg-warn" /> Late</span><span className="flex items-center gap-1"><span className="size-2.5 rounded bg-bad" /> Missing</span><span className="flex items-center gap-1"><span className="size-2.5 rounded bg-line" /> Sunday / away</span></p>
            </div>
            {full ? <div className="mt-3 space-y-3">{((ups.data ?? []) as Parameters<typeof UpdateCard>[0]['d'][]).slice(0, 2).map((d) => <UpdateCard key={d.id} d={d} />)}{!ups.data?.length && <p className="card p-4 text-sm text-muted">No daily updates yet.</p>}</div>
              : <p className="mt-2 text-xs text-muted">Update text is for their managers and Admin.</p>}
          </Section>}
          {(isCalling || ((kpis.data ?? []) as Kpi[]).length > 0) && <Section title="This week’s numbers">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {isCalling && w && [['Calls', w.calls], ['Connected', w.connected], ['Demos', w.demos]].map(([l, n]) => <div key={l as string} className="card p-3"><p className="text-xs text-muted">{l}</p><p className="text-xl font-bold tabular-nums">{n}</p></div>)}
              {((kpis.data ?? []) as Kpi[]).filter((k) => !(isCalling && ['calls', 'connected', 'demos'].includes(k.source))).map((k) => <div key={k.id} className="card p-3"><p className="truncate text-xs text-muted">{k.name}</p><p className="text-xl font-bold tabular-nums">{Number(k.value)}{k.unit && <span className="text-sm font-normal text-muted"> {k.unit}</span>}</p>{k.weekly_target != null && <p className="text-xs text-muted">target {k.weekly_target}</p>}</div>)}
            </div>
          </Section>}
          <Goals user={u.id} goals={gl} kpis={((kpis.data ?? []) as Kpi[])} canSet={me.role === 'admin' || (me.role === 'manager' && u.can_manage)} isMe={u.id === me.id} />
          {deptGoals.length > 0 && <Section title={u.id === me.id ? 'My department goals' : 'Department goals'}><ul className="card divide-y divide-line">{deptGoals.map((g) => <li key={g.id} className="px-4 py-3"><p className="flex justify-between gap-2 text-sm font-medium"><span className="min-w-0 break-words">{g.title}</span><span className="tabular-nums">{Number(g.actual)}/{Number(g.target)}</span></p><span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-blue" style={{ width: `${Math.min(100, g.pct)}%` }} /></span></li>)}</ul></Section>}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Section title="Activity">
          {((events.data ?? []) as Event[]).length ? <ol className="card divide-y divide-line">{((events.data ?? []) as Event[]).map((e) => <li key={e.id} className="px-4 py-2.5 text-sm"><p className="break-words">{e.summary}</p><p className="text-xs text-muted">{shortWhen(e.created_at)}{e.department_id && dmap[e.department_id] ? ` · ${dmap[e.department_id].short}` : ''}</p></li>)}</ol> : <p className="card p-4 text-sm text-muted">No activity yet.</p>}
        </Section>
        <div className="space-y-6">
          {(calls.data?.length ?? 0) > 0 && <Section title="Calls with Abhigyan">
            <ul className="card divide-y divide-line">{(calls.data ?? []).map((f) => <li key={f.id}><Link href={`/schedule?call=${f.id}`} className="flex flex-wrap items-center gap-2 px-4 py-2.5 hover:bg-tint/60"><span className="min-w-0 flex-1 text-sm font-medium">{istWhen(f.starts_at)}</span><Pill tone={CALL_STATE[f.status].tone}>{CALL_STATE[f.status].label}</Pill>{f.outcome && <span className="w-full truncate text-xs text-muted">{f.outcome}</span>}</Link></li>)}</ul>
          </Section>}
          {meets_.length > 0 && <Section title="Meetings"><ul className="card divide-y divide-line">{meets_.map((m) => <li key={m.id}><Link href={`/meetings/${m.id}`} className="flex min-h-12 items-center justify-between gap-2 px-4 hover:bg-tint/60"><span className="truncate text-sm font-medium">{m.title}</span><span className="shrink-0 text-xs text-muted">{m.starts_at && shortWhen(m.starts_at)}</span></Link></li>)}</ul></Section>}
          {(brain.data?.length ?? 0) > 0 && <Section title="Brain pages written"><ul className="card divide-y divide-line">{(brain.data ?? []).map((b) => <li key={b.id}><Link href={`/brain/${b.id}`} className="flex min-h-12 items-center gap-2 px-4 hover:bg-tint/60"><BookOpen size={16} className="text-blue-text" /><span className="truncate text-sm font-medium">{b.title}</span></Link></li>)}</ul></Section>}
          {(u.id === me.id || u.can_manage || me.role === 'admin') && <Feedback user={u.id} list={(fb.data ?? []) as { id: number; author_name: string; body: string; created_at: string }[]} canAdd={u.id !== me.id && (me.role === 'admin' || (me.role === 'manager' && u.can_manage))} />}
        </div>
      </div>
      {u.reports.length > 0 && <Section title={u.id === me.id ? 'Reports to me' : `Reports to ${u.full_name.split(' ')[0]}`}>
        <ul className="card divide-y divide-line">{u.reports.map((x) => <li key={x.id}><Link href={`/team/${x.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-tint/60"><Avatar name={x.name} size={36} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.name}</span><span className="block truncate text-xs text-muted">{x.title}</span></span>{x.type === 'dotted' ? <Pill tone="grey">Dotted</Pill> : !x.primary && <Pill tone="blue">Dual</Pill>}</Link></li>)}</ul>
      </Section>}
      {me.role === 'admin' && history.data && history.data.length > 0 && <Section title="Account history"><AuditList rows={history.data} names={Object.fromEntries((all.data ?? []).map((x) => [x.id, x.full_name]))} /></Section>}
    </div>
  )
}
