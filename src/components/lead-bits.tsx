import { Flame, Phone, UserPlus } from 'lucide-react'
import Link from 'next/link'
import { dueState, PRIORITY, shortWhen, stageOf, type Lead, type Stage } from '@/lib/leads'
import { showPhone } from '@/lib/format'
import { Avatar, button } from './ui'

export const StagePill = ({ stage }: { stage: Stage }) => {
  const s = stageOf(stage)
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>
}
export const PriorityTag = ({ p }: { p: Lead['priority'] }) => (
  <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${PRIORITY[p].cls}`}>{p === 'hot' && <Flame size={12} />}{PRIORITY[p].label}</span>
)
export function DueText({ iso, prefix = 'Follow-up' }: { iso: string | null; prefix?: string }) {
  const s = dueState(iso)
  if (!iso || !s) return null
  return <span className={`text-xs font-semibold ${s === 'overdue' ? 'text-bad' : s === 'today' ? 'text-warn' : 'text-muted'}`}>{prefix}: {shortWhen(iso)}{s === 'overdue' && ' (overdue)'}</span>
}
const clean = (n: string) => n.replace('[Sample] ', '')

/** Lead card for phone lists and Kanban. */
export function LeadCard({ lead, owner, onAssign, compact = false }: { lead: Lead; owner?: string; onAssign?: (l: Lead) => void; compact?: boolean }) {
  const overdue = dueState(lead.next_follow_up_at) === 'overdue'
  return (
    <div className={`card relative p-3.5 ${overdue ? 'border-l-4 border-l-bad' : ''}`}>
      <div className="flex items-start gap-2">
        <Link href={`/leads/${lead.id}`} className="min-w-0 flex-1 after:absolute after:inset-0">
          <p className="truncate font-semibold">{clean(lead.full_name)}{lead.is_sample && <span className="ml-1.5 rounded bg-warn-bg px-1 text-[10px] font-bold text-warn">SAMPLE</span>}</p>
          <p className="truncate text-sm text-muted">{lead.course ?? 'No course'} · {lead.source}</p>
        </Link>
        {!compact && <StagePill stage={lead.stage} />}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <PriorityTag p={lead.priority} />
        <span className="text-xs text-muted">{lead.attempts} call{lead.attempts === 1 ? '' : 's'}</span>
        <DueText iso={lead.next_follow_up_at} />
      </div>
      <div className="mt-2 flex items-center gap-2">
        {owner ? <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted"><Avatar name={owner} size={22} /><span className="truncate">{owner}</span>{onAssign && <button onClick={() => onAssign(lead)} aria-label={`Change who has ${clean(lead.full_name)}`} className="relative z-10 min-h-9 shrink-0 px-1.5 font-semibold text-blue-text hover:underline">Change</button>}</span> : onAssign ? <button onClick={() => onAssign(lead)} aria-label={`Assign ${clean(lead.full_name)}`} className={button('secondary', 'sm') + ' relative z-10'}><UserPlus size={16} /> Assign</button> : <span className="text-xs font-semibold text-warn">Unassigned</span>}
        <a href={`tel:${lead.mobile}`} aria-label={`Call ${clean(lead.full_name)}`} className="relative z-10 ml-auto flex size-11 items-center justify-center rounded-full bg-ok-bg text-ok"><Phone size={18} /></a>
      </div>
      {!compact && <p className="sr-only">{showPhone(lead.mobile)}</p>}
    </div>
  )
}
