'use client'

import { CircleCheckBig, Copy, List, MessageCircle, Phone, SkipForward, Square, ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { dueState, shortWhen, ago, type Lead, type Template } from '@/lib/leads'
import { showPhone } from '@/lib/format'
import { useToast } from './client'
import { DueText, PriorityTag, StagePill } from './lead-bits'
import { Disposition, Script } from './lead-forms'
import { WaReply } from './wa-reply'
import { Avatar, button, Empty } from './ui'

const FILTERS = [['all', 'All'], ['follow', 'Follow-ups'], ['new', 'New'], ['retry', 'Retry']] as const
const why = (l: Lead) => (l.next_follow_up_at ? (dueState(l.next_follow_up_at) === 'overdue' ? `Follow-up overdue (${shortWhen(l.next_follow_up_at)})` : `Follow-up due ${shortWhen(l.next_follow_up_at)}`) : l.attempts === 0 ? `New lead, ${ago(l.created_at)}` : `Retry, ${l.attempts} calls so far`)

export function CallQueue({ queue, templates, script, lastNote, me, todayCalls, todayConnects, brain = [] }: { queue: Lead[]; templates: Template[]; script: string; lastNote: Record<string, string>; me: { id: string; name: string }; todayCalls: number; todayConnects: number; brain?: { id: string; title: string }[] }) {
  const router = useRouter(); const toast = useToast()
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all')
  const [skipped, setSkipped] = useState<string[]>([])
  const [focus, setFocus] = useState(true)
  const [pickId, setPickId] = useState<string | null>(null)
  const [callStart, setCallStart] = useState<number | null>(null)
  const [logging, setLogging] = useState(false)
  const [wa, setWa] = useState(false)
  const list = useMemo(() => queue.filter((l) => filter === 'all' || (filter === 'follow' ? l.next_follow_up_at : filter === 'new' ? l.attempts === 0 && !l.next_follow_up_at : l.attempts > 0 && !l.next_follow_up_at)), [queue, filter])
  const ordered = [...list.filter((l) => !skipped.includes(l.id)), ...list.filter((l) => skipped.includes(l.id))]
  const lead = ordered.find((l) => l.id === pickId) ?? ordered[0]
  useEffect(() => { try { setFocus(localStorage.getItem('crm-queue-focus') !== 'list') } catch {} }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      if (e.key === 'c' && lead) { e.preventDefault(); call() }
      if ((e.key === 'j' || e.key === 'k') && lead) { const i = ordered.indexOf(lead); const n = ordered[i + (e.key === 'j' ? 1 : -1)]; if (n) { setPickId(n.id); setLogging(false) } }
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  })
  const call = () => { if (!lead) return; setCallStart(Date.now()); setLogging(true); if (matchMedia('(pointer: coarse)').matches) location.href = `tel:${lead.mobile}` }
  const next = () => { setPickId(null); setCallStart(null); setLogging(false); router.refresh() }
  const n = (l: Lead) => l.full_name.replace('[Sample] ', '')

  return (
    <div className="lg:grid lg:grid-cols-[300px_1fr_420px] lg:gap-4">
      <div className="lg:col-span-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">Call queue <span className="text-base font-medium text-muted">{list.length}</span></h1>
          <span className="text-sm text-muted">Today: <b className="text-ink">{todayCalls}</b> calls · <b className="text-ink">{todayConnects}</b> connects</span>
          <button onClick={() => { const v = !focus; setFocus(v); try { localStorage.setItem('crm-queue-focus', v ? 'focus' : 'list') } catch {} }} className={button('secondary', 'sm') + ' lg:hidden'}>{focus ? <><List size={18} /> List</> : <><Square size={18} /> One at a time</>}</button>
        </div>
        <div className="scrollbar-none -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {FILTERS.map(([k, l]) => <button key={k} onClick={() => { setFilter(k); setPickId(null) }} aria-pressed={filter === k} className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold ${filter === k ? 'bg-blue text-on-blue' : 'border border-line bg-surface'}`}>{l}</button>)}
        </div>
      </div>

      {!lead ? (
        <div className="lg:col-span-3"><Empty icon={<CircleCheckBig size={24} />} title="Queue clear. All follow-ups done." text={`Great work: ${todayCalls} calls and ${todayConnects} connects today. Check Leads for anything else.`} action={{ href: '/leads', label: 'Go to Leads' }} /></div>
      ) : (
        <>
          <aside className={`${focus ? 'max-lg:hidden' : ''} lg:block`}>
            <ul className="space-y-2 lg:max-h-[calc(100dvh-12rem)] lg:overflow-y-auto lg:pr-1">
              {ordered.map((l) => (
                <li key={l.id}><button onClick={() => { setPickId(l.id); setLogging(false); setCallStart(null); setFocus(true) }} className={`card w-full p-3 text-left ${l.id === lead.id ? 'ring-2 ring-blue' : ''} ${dueState(l.next_follow_up_at) === 'overdue' ? 'border-l-4 border-l-bad' : ''}`}>
                  <span className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{n(l)}</span><StagePill stage={l.stage} /></span>
                  <span className="mt-0.5 block truncate text-xs text-muted">{why(l)}{skipped.includes(l.id) && ' · skipped'}</span>
                </button></li>
              ))}
            </ul>
          </aside>

          <section className={`${focus ? '' : 'max-lg:hidden'} space-y-4`}>
            <article className="card p-5">
              <div className="flex items-start gap-3">
                <Avatar name={n(lead)} size={48} />
                <div className="min-w-0 flex-1">
                  <Link href={`/leads/${lead.id}`} className="block break-words text-xl font-semibold hover:underline">{n(lead)}</Link>
                  <p className="text-sm text-muted">{lead.course ?? 'No course'} · {lead.source}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2"><StagePill stage={lead.stage} /><PriorityTag p={lead.priority} /><span className="text-xs text-muted">{lead.attempts} call{lead.attempts === 1 ? '' : 's'}</span><DueText iso={lead.next_follow_up_at} /></div>
              <p className="mt-2 text-sm font-medium text-blue-text">{why(lead)}</p>
              {lastNote[lead.id] && <p className="mt-2 line-clamp-2 text-sm italic text-muted">“{lastNote[lead.id]}”</p>}
              <p className="mt-3 flex items-center gap-1 text-lg font-semibold tabular-nums">{showPhone(lead.mobile)}<button aria-label="Copy number" onClick={() => { navigator.clipboard.writeText(lead.mobile); toast({ ok: true, message: 'Number copied.' }) }} className="flex size-10 items-center justify-center rounded-lg text-muted hover:bg-tint"><Copy size={16} /></button></p>
            </article>
            <Script text={script} lead={lead} me={me.name} brain={brain} />
            {!logging && (
              <div className="fixed inset-x-0 bottom-16 z-20 space-y-2 border-t border-line bg-surface p-3 sm:static sm:border-0 sm:bg-transparent sm:p-0 lg:hidden">
                <Actions onCall={call} onWa={() => setWa(true)} />
                <div className="flex justify-between gap-1 text-sm">
                  <button onClick={() => setLogging(true)} className={button('ghost', 'sm')}>Log outcome without calling</button>
                  <button onClick={() => { setSkipped([...skipped, lead.id]); setPickId(null) }} className={button('ghost', 'sm')}><SkipForward size={16} /> Skip</button>
                  <Link href={`/leads/${lead.id}`} className={button('ghost', 'sm')}><ExternalLink size={16} /> Open</Link>
                </div>
              </div>
            )}
            <div className="hidden lg:block"><Actions onCall={call} onWa={() => setWa(true)} /><p className="mt-2 text-xs text-muted">Keys: C call · J/K next/previous lead</p></div>
          </section>

          <section className={`${logging ? '' : 'max-lg:hidden'} ${focus ? '' : 'max-lg:hidden'}`}>
            <div className="card p-4 max-lg:mt-4">
              {callStart && <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-ok"><span className="size-2 animate-pulse rounded-full bg-ok" /> On call with {n(lead)}</p>}
              <Disposition key={lead.id + String(callStart)} lead={lead} startedAt={callStart} onCancel={() => { setLogging(false); setCallStart(null) }} onSaved={(r) => { toast(r); next() }} />
            </div>
          </section>
        </>
      )}
      {wa && lead && <WaReply key={lead.id} lead={lead} templates={templates} me={me} onClose={() => setWa(false)} />}
    </div>
  )
}

function Actions({ onCall, onWa }: { onCall: () => void; onWa: () => void }) {
  return (
    <div className="grid grid-cols-[2fr_1fr] gap-2">
      <button onClick={onCall} className={button('primary') + ' h-14 !bg-[#1F9D55] text-lg !text-white'}><Phone size={22} /> Call</button>
      <button onClick={onWa} aria-label="Prepare WhatsApp reply" title="Prepare WhatsApp reply" className={button('secondary') + ' h-14'}><MessageCircle size={22} className="text-[#25D366]" /> WhatsApp</button>
    </div>
  )
}
