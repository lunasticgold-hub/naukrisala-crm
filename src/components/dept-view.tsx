'use client'

import { BookOpen, CalendarDays, ChevronRight, Columns3, List, Users } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { shortWhen } from '@/lib/leads'
import { BOARD_COLS, istDate, roleName, type Announcement, type BoardTask, type Dept, type Kpi, type Progress } from '@/lib/workspace'
import { RagPill } from './people-bits'
import { BoardSummary, TaskDetail } from './task-detail'
import { Board } from './tasks-view'
import { Announcements } from './workspace-client'
import { Avatar, button } from './ui'

type Person = { id: string; full_name: string; role: string }
const VIEWS = [['board', 'Board', Columns3], ['list', 'List', List], ['deadlines', 'Deadlines', CalendarDays], ['team', 'Team', Users]] as const

export function DeptView({ dept, depts, board, members, kpis, anns, brainCount, people, me, canPostAll, postDepts }: {
  dept: Dept; depts: Dept[]; board: BoardTask[]; members: Progress[]; kpis: Kpi[]; anns: Announcement[]; brainCount: number; people: Person[]; me: { id: string; role: string }; canPostAll: boolean; postDepts: string[]
}) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('board')
  const [detail, setDetail] = useState<string | null>(null); const [peek, setPeek] = useState<BoardTask | null>(null)
  const open = (t: BoardTask) => (t.full_access ? setDetail(t.id) : setPeek(t))
  const lead = people.find((p) => p.id === dept.lead_user_id)
  const boss = me.role !== 'caller'
  const live = board.filter((t) => t.status !== 'completed')
  const doneWeek = board.filter((t) => t.status === 'completed').length
  const sent = members.filter((m) => m.update_today).length
  const byDay = live.filter((t) => t.due_at).sort((a, b) => a.due_at!.localeCompare(b.due_at!)).reduce<Record<string, BoardTask[]>>((g, t) => {
    const k = new Date(t.due_at!) < new Date() ? 'overdue' : new Date(new Date(t.due_at!).getTime() + 330 * 60000).toISOString().slice(0, 10); (g[k] ??= []).push(t); return g
  }, {})
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start gap-3">
        <span aria-hidden className="mt-1.5 size-4 shrink-0 rounded-full" style={{ background: dept.colour }} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold tracking-tight sm:text-2xl">{dept.name}</h1>
          <p className="text-sm text-muted">{dept.description}</p>
          <p className="mt-1 text-sm">{dept.status === 'tbc' ? <b className="text-warn">Owner to be confirmed: approvals go to Admin</b> : lead ? <>Lead: {boss || lead.id === me.id ? <Link href={`/team/${lead.id}`} className="font-semibold text-blue-text">{lead.full_name}</Link> : <b>{lead.full_name}</b>}</> : 'No lead yet'}{dept.status === 'planned' && <b className="ml-2 text-blue-text">Planned team</b>}</p>
        </div>
        <Link href={`/brain?section=${dept.id}`} className={button('secondary', 'sm')}><BookOpen size={18} /> Brain section ({brainCount})</Link>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card p-3.5"><p className="text-sm text-muted">Open tasks</p><p className="text-2xl font-bold tabular-nums">{live.length}</p></div>
        <div className="card p-3.5"><p className="text-sm text-muted">Blocked</p><p className={`text-2xl font-bold tabular-nums ${live.some((t) => t.status === 'blocked') ? 'text-bad' : ''}`}>{live.filter((t) => t.status === 'blocked').length}</p></div>
        <div className="card p-3.5"><p className="text-sm text-muted">Done (14 days)</p><p className="text-2xl font-bold tabular-nums">{doneWeek}</p></div>
        <div className="card p-3.5"><p className="text-sm text-muted">{boss ? 'Updates today' : 'My update today'}</p><p className="text-2xl font-bold tabular-nums">{boss ? `${sent}/${members.filter((m) => m.role !== 'admin').length}` : sent ? 'Sent' : 'Not yet'}</p></div>
      </div>
      {kpis.length > 0 && <section><h2 className="mb-3 text-lg font-semibold">This week’s numbers</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{kpis.map((k) => <div key={k.id} className="card p-3.5"><p className="truncate text-sm text-muted">{k.name}</p><p className="text-2xl font-bold tabular-nums">{Number(k.value)}{k.unit && <span className="text-sm font-normal text-muted"> {k.unit}</span>}</p>{(k.weekly_target ?? (k.daily_target != null ? k.daily_target * 6 : null)) != null && <p className="text-xs text-muted">target {k.weekly_target ?? (k.daily_target ?? 0) * 6}</p>}</div>)}</div>
        <p className="mt-2 text-xs text-muted">Automatic numbers come from the CRM; the rest come from each person’s daily update.</p></section>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0">
          <div role="tablist" className="mb-3 flex rounded-[10px] border border-line bg-surface p-1">{VIEWS.filter(([k]) => boss || k !== 'team').map(([k, l, Icon]) => <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold ${view === k ? 'bg-tint text-blue-text' : 'text-muted'}`}><Icon size={16} className="max-[400px]:hidden" />{l}</button>)}</div>
          {view === 'board' ? <Board rows={board} depts={depts.filter((d) => d.id === dept.id)} people={people.filter((p) => (boss ? members.some((m) => m.id === p.id) : board.some((t) => t.assignee_id === p.id)))} me={me} onOpen={open} />
            : view === 'list' ? (live.length ? <ul className="card divide-y divide-line">{live.map((t) => <li key={t.id}><button onClick={() => open(t)} className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left hover:bg-tint/60"><span className="min-w-0 flex-1 font-medium">{t.title}</span><span className="text-xs text-muted">{t.assignee_name}{t.due_at ? ` · ${shortWhen(t.due_at)}` : ''}</span><span className="text-xs font-semibold">{BOARD_COLS.find(([k]) => k === t.status)?.[1]}</span></button></li>)}</ul> : <p className="card p-5 text-sm text-muted">No open tasks.</p>)
            : view === 'deadlines' ? (Object.keys(byDay).length ? <div className="space-y-4">{Object.entries(byDay).map(([day, ts]) => (
              <section key={day}><h3 className={`mb-2 text-sm font-semibold ${day === 'overdue' ? 'text-bad' : ''}`}>{day === 'overdue' ? 'Overdue' : istDate(day + 'T12:00:00+05:30', { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
                <ul className="card divide-y divide-line">{ts.map((t) => <li key={t.id}><button onClick={() => open(t)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left hover:bg-tint/60"><span className="min-w-0 flex-1 text-sm font-medium">{t.title}</span><span className="text-xs text-muted">{t.assignee_name.split(' ')[0]}</span></button></li>)}</ul></section>))}</div> : <p className="card p-5 text-sm text-muted">No deadlines set.</p>)
            : <ul className="card divide-y divide-line">{members.map((m) => <li key={m.id}><Link href={`/team/${m.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-tint/60"><Avatar name={m.full_name} size={38} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.full_name}{m.id === dept.lead_user_id && <span className="ml-1.5 text-xs font-semibold text-blue-text">Lead</span>}</span><span className="block truncate text-xs text-muted">{m.title ?? roleName(m.role)} · {m.role === 'admin' ? '' : m.update_today ? 'update sent' : m.update_missing ? 'update missing' : 'update not yet'}</span></span><RagPill rag={m.rag} reason={m.rag_reason} /><ChevronRight size={18} className="text-muted" /></Link></li>)}
              {!members.length && <li className="p-4 text-sm text-muted">Nobody in this department yet.{me.role === 'admin' ? ' Add people in Settings → Organisation.' : ''}</li>}</ul>}
        </section>
        <Announcements list={anns} depts={depts} me={me} canPostAll={canPostAll} postDepts={postDepts} dept={dept.id} />
      </div>
      {detail && <TaskDetail id={detail} me={me} people={people} depts={depts} onClose={() => setDetail(null)} />}
      {peek && <BoardSummary t={peek} onClose={() => setPeek(null)} />}
    </div>
  )
}
