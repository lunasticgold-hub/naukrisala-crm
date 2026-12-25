'use client'

import { Bot, Send, UserX } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { shortWhen } from '@/lib/leads'
import { noteLive, sendNoteTaker } from '@/lib/meeting-actions'
import { stamp, type Meeting } from '@/lib/meetings'
import { isMeet, OPEN, STEP, toSeg, why, type BotState, type Line, type Run } from '@/lib/note-bot'
import { useToast } from './client'
import { button } from './ui'

const time = (t: string) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })

/** What "NaukriSala Notes" is doing in this meeting: each step with its time, the words as they arrive, and the reason when there are none. */
export function NoteBot({ m, first, bot, canSend, admin, onRemove }: { m: Meeting; first: Run | null; bot: BotState; canSend: boolean; admin: boolean; onRemove: (() => void) | null }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [run, setRun] = useState(first); const [lines, setLines] = useState<Line[]>([]); const end = useRef<HTMLDivElement>(null); const stick = useRef(true); const was = useRef(first?.state)
  useEffect(() => setRun(first), [first])
  const open = Boolean(run && OPEN.includes(run.state)), live = open && run!.state !== 'scheduled', joinAt = run ? new Date(run.join_at).getTime() : 0
  useEffect(() => {
    if (!open) return
    let on = true
    const look = async () => { const r = await noteLive(m.id).catch(() => null); if (!on || !r) return; setLines(r.lines); setRun(r.run); if (r.run && r.run.state !== was.current) { was.current = r.run.state; router.refresh() } }
    // Every 4 seconds while it matters: from 2 minutes before the start until the text is ready.
    void look(); const t = setInterval(() => { if (live || Date.now() > joinAt - 120_000) void look() }, 4000); return () => { on = false; clearInterval(t) }
  }, [open, live, joinAt, m.id, router])
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: 'nearest' }) }, [lines.length])
  if (!bot.on && !run) return null
  const s = run?.state, over = m.ends_at ? new Date(m.ends_at).getTime() < Date.now() - 30 * 60e3 : false
  const text = !run ? (isMeet(m.link) ? 'The note taker is not booked for this meeting.' : 'The note taker joins Google Meet only. This meeting has no Google Meet link.')
    : s === 'scheduled' ? (run.why === 'offline' ? why('offline') + ' It still comes if the server returns before the meeting ends.' : `“NaukriSala Notes” joins by itself at ${time(run.join_at)}. Admit it when Google Meet asks.`)
    : s === 'joining' ? 'Opening the meeting…' : s === 'lobby' ? 'It is waiting in the lobby. In Google Meet, admit “NaukriSala Notes”. It waits 10 minutes.'
    : s === 'listening' ? 'It is listening. Muted, camera off, nothing is recorded.' : s === 'writing' ? (run.left_n ? `The meeting is over. Still writing down ${run.left_n} ${run.left_n === 1 ? 'piece' : 'pieces'} of what was said.` : 'The meeting is over. Finishing the text.')
    : s === 'done' ? why(run.why) : why(run.why)
  return (
    <section className={`card mb-4 p-4 ${s === 'lobby' ? 'border-amber-400 bg-warn-bg' : s === 'failed' ? 'border-bad' : ''}`} aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <Bot size={20} aria-hidden /><h2 className="mr-auto font-semibold">{s === 'lobby' ? 'Admit “NaukriSala Notes”' : 'NaukriSala Notes'}</h2>
        {live && onRemove && s !== 'writing' && <button onClick={onRemove} className={button('danger', 'sm')}><UserX size={16} /> Remove note taker</button>}
        {!open && canSend && bot.on && isMeet(m.link) && !over && <button disabled={busy} onClick={() => go(async () => { const r = await sendNoteTaker(m.id); toast(r); router.refresh() })} className={button(s === 'done' ? 'secondary' : 'primary', 'sm')}><Send size={16} /> {busy ? 'Sending…' : run ? 'Send it again' : 'Send note taker'}</button>}
      </div>
      <p className={`mt-1 text-sm ${s === 'failed' ? 'font-medium text-bad' : 'text-muted'}`}>{text}{run?.partial && s === 'done' && ' These notes cover only part of the meeting.'}{Boolean(run?.lost) && s === 'done' && ` ${run!.lost} short ${run!.lost === 1 ? 'piece' : 'pieces'} could not be placed.`}</p>
      {!bot.online && bot.on && open && s !== 'scheduled' && <p className="mt-1 text-sm font-medium text-bad">The server has not answered for 2 minutes.</p>}
      {run && run.timeline.length > 0 && <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">{run.timeline.map((x, i) => <li key={i}><b className={i === run.timeline.length - 1 ? 'text-ink' : 'font-medium'}>{STEP[x.s] ?? x.s}</b> {time(x.at)}</li>)}</ol>}
      {live && (lines.length > 0 || s === 'listening') && (
        <div onScroll={(e) => { const d = e.currentTarget; stick.current = d.scrollHeight - d.scrollTop - d.clientHeight < 60 }} className="mt-3 max-h-80 overflow-y-auto rounded-lg border border-line p-3">
          {!lines.length ? <p className="text-sm text-muted">{run!.left_n > 0 ? `It hears you: ${run!.left_n} ${run!.left_n === 1 ? 'piece' : 'pieces'} of speech so far. ${run!.left_n > 3 ? 'The words are written down as fast as this server can, or after the meeting.' : 'The words come soon.'}` : 'Words appear here a little after they are spoken.'}</p> : <ol className="space-y-2">{lines.map(toSeg).map((l, i) => <li key={lines[i].id} className="flex gap-3 text-sm"><span className="w-12 shrink-0 text-xs tabular-nums text-muted">{stamp(l.start)}</span><p className="min-w-0 break-words"><b>{l.speaker}</b><br />{l.text || '(not clear)'}</p></li>)}</ol>}
          <div ref={end} />
        </div>)}
      {admin && !bot.online && bot.on && <p className="mt-2 text-sm"><Link href="/settings/note-taker" className="font-semibold underline">See the server’s state</Link>{bot.seen_at && ` · last answer ${shortWhen(bot.seen_at)}`}</p>}
      <p className="mt-2 text-xs text-muted">Notes come from what is said. Anything only shown on a shared screen is not in them.</p>
    </section>
  )
}
