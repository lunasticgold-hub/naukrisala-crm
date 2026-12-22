'use client'

import { CalendarDays, Plus, Search, Users, Video } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { istToIso, shortWhen } from '@/lib/leads'
import { createMeeting } from '@/lib/meeting-actions'
import { addCalendarMeeting, startJitsiMeeting } from '@/lib/free-actions'
import type { CalEvent } from '@/lib/google'
import { BOT, PLATFORM, type Attendee, type Meeting, type NoteTaker, type Notes } from '@/lib/meetings'
import { Sheet, useToast } from './client'
import { BotChip, NotConnected, RemoveSheet } from './meeting-bits'
import { Avatar, button, Empty, inputClass } from './ui'

type Person = { id: string; full_name: string; role: string }

export function MeetingsList({ meetings, attendees, notes, counts, settings, people, me, calendar, jitsi, serverOnline }: { meetings: Meeting[]; attendees: Attendee[]; notes: Pick<Notes, 'meeting_id' | 'summary' | 'transcript'>[]; counts: Record<string, { proposed: number; approved: number }>; settings: NoteTaker; people: Person[]; me: { id: string; role: string }; calendar: { ok: boolean; message?: string; events: CalEvent[] } | null; jitsi: boolean; serverOnline: boolean }) {
  const router = useRouter(); const toast = useToast(); const [calBusy, goCal] = useTransition(); const [team, setTeam] = useState(false)
  const [tab, setTab] = useState<'up' | 'past'>('up'); const [q, setQ] = useState(''); const [adding, setAdding] = useState(false); const [removing, setRemoving] = useState<Meeting | null>(null)
  const note = Object.fromEntries(notes.map((n) => [n.meeting_id, n]))
  const now = Date.now()
  const upcoming = (m: Meeting) => BOT[m.bot_status]?.live || m.status === 'recording' || (m.starts_at && new Date(m.starts_at).getTime() > now - 2 * 3600e3 && !['ready', 'processing', 'cancelled'].includes(m.status))
  const ql = q.trim().toLowerCase()
  const match = (m: Meeting) => !ql || m.title.toLowerCase().includes(ql) || (note[m.id]?.summary ?? '').toLowerCase().includes(ql) || (note[m.id]?.transcript ?? []).some((s) => s.text.toLowerCase().includes(ql))
  const list = meetings.filter((m) => (ql ? true : tab === 'up' ? upcoming(m) : !upcoming(m))).filter(match)
  if (tab === 'up' && !ql) list.reverse()
  const canRemove = (m: Meeting) => me.role === 'admin' || (me.role === 'manager' && m.organiser_id === me.id && settings.manager_remove)
  const hit = (m: Meeting) => (ql ? (note[m.id]?.transcript ?? []).find((s) => s.text.toLowerCase().includes(ql)) : undefined)

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-[22px] font-bold tracking-tight sm:text-2xl">Meetings</h1>
        {jitsi && <button onClick={() => setTeam(true)} className={button('primary', 'sm')}><Users size={18} /> Start team meeting</button>}
        <button onClick={() => setAdding(true)} className={button(jitsi ? 'secondary' : 'primary', 'sm')}><Plus size={18} /> Add meeting</button>
      </div>
      {!serverOnline && <NotConnected admin={me.role === 'admin'} />}
      <p className="mb-4 text-sm text-muted">Team meetings on your own Jitsi room are recorded from the CRM for free. For Google Meet, Zoom or Teams, tap Record on the meeting page or upload the recording or transcript; no bot joins those calls. Instant meetings that are not in your calendar: add them here with the link.</p>
      {calendar && (
        <section className="mb-5">
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><CalendarDays size={18} aria-hidden /> From your Google Calendar (next 7 days)</h2>
          {!calendar.ok ? <p className="rounded-lg bg-warn-bg p-3 text-sm text-warn">{calendar.message}</p> : !calendar.events.length ? <p className="text-sm text-muted">No meetings in your calendar this week.</p> : (
            <ul className="space-y-2">{calendar.events.map((e) => { const have = meetings.find((m) => (m as Meeting & { calendar_event_id?: string }).calendar_event_id === e.id); return (
              <li key={e.id} className="card flex flex-wrap items-center gap-2 p-3"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{e.title}</span><span className="block text-xs text-muted">{shortWhen(e.start)} · {PLATFORM[e.platform]}{e.attendees.length ? ` · ${e.attendees.length} guests` : ''}</span></span>
                {have ? <Link href={`/meetings/${have.id}`} className={button('secondary', 'sm')}>Open</Link>
                  : <button disabled={calBusy} onClick={() => goCal(async () => { const r = await addCalendarMeeting(e); if (r?.ok && r.id) router.push(`/meetings/${r.id}`); else toast(r) })} className={button('secondary', 'sm')}>Record / Upload notes</button>}</li>) })}</ul>
          )}
        </section>
      )}
      {settings.paused && <p className="mb-4 rounded-lg bg-warn-bg p-3 text-sm font-medium text-warn">The note taker is paused for all meetings. {me.role === 'admin' && <Link href="/settings/note-taker" className="underline">Turn it back on</Link>}</p>}
      <label className="relative mb-3 block"><Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, summaries and transcripts" aria-label="Search meetings" className={inputClass + ' pl-10'} /></label>
      {!ql && <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-line/50 p-1">{([['up', 'Upcoming & live'], ['past', 'Past']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`h-10 rounded-lg text-sm font-semibold ${tab === k ? 'bg-surface shadow-card' : 'text-muted'}`}>{l}</button>)}</div>}
      {!list.length ? <Empty icon={<Video size={24} />} title={ql ? 'Nothing found' : tab === 'up' ? 'No upcoming meetings' : 'No past meetings yet'} text="Tap + Note Taker and paste a Google Meet, Zoom or Teams link. For an in-person meeting, add it and write or paste the notes after." /> : (
        <ul className="space-y-3">{list.map((m) => {
          const ppl = attendees.filter((a) => a.meeting_id === m.id); const c = counts[m.id]; const h = hit(m)
          return (
            <li key={m.id} className="card p-4">
              <div className="flex flex-wrap items-start gap-2">
                <Link href={`/meetings/${m.id}`} className="mr-auto min-w-0"><span className="block break-words font-semibold hover:underline">{m.title}</span>
                  <span className="block text-sm text-muted">{m.starts_at ? shortWhen(m.starts_at) : ''} · {PLATFORM[m.platform]}{m.series_key && ' · repeats'}{m.visibility === 'admin_only' && ' · Admin only'}</span></Link>
                <BotChip m={m} />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="flex -space-x-2">{ppl.slice(0, 5).map((a) => <span key={a.id} className="rounded-full ring-2 ring-surface"><Avatar name={a.display_name} size={28} /></span>)}</span>
                {ppl.length > 5 && <span className="text-xs text-muted">+{ppl.length - 5}</span>}
                {c && <span className="ml-auto text-xs text-muted">{c.proposed} proposed · {c.approved} approved tasks</span>}
              </div>
              {(h || note[m.id]?.summary) && <p className="mt-2 line-clamp-2 text-sm text-muted">{h ? `“${h.text}” — ${h.speaker}` : note[m.id]?.summary}</p>}
              {canRemove(m) && upcoming(m) && ['will_join', 'joining', 'waiting_admit', 'recording'].includes(m.bot_status) && (
                <button onClick={() => setRemoving(m)} className={button(BOT[m.bot_status]?.live ? 'danger' : 'secondary', 'sm') + ' mt-3'}>Remove note taker</button>
              )}
            </li>
          )
        })}</ul>
      )}
      {adding && <AddMeeting people={people} me={me} onClose={() => setAdding(false)} />}
      {team && <TeamMeeting people={people} me={me} onClose={() => setTeam(false)} />}
      {removing && <RemoveSheet m={removing} admin={me.role === 'admin'} onClose={() => setRemoving(null)} />}
    </>
  )
}

function AddMeeting({ people, me, onClose }: { people: Person[]; me: { id: string; role: string }; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [err, setErr] = useState<{ message: string; field?: string } | null>(null)
  const [who, setWho] = useState<string[]>([]); const [when, setWhen] = useState<'now' | 'later'>('now'); const [at, setAt] = useState('')
  return (
    <Sheet title="Send the note taker" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget)
        const p = { title: f.get('title'), link: f.get('link'), starts_at: when === 'later' && at ? istToIso(at) : '', attendees: who, emails: String(f.get('emails') ?? '').split(/[\s,;]+/).filter(Boolean), series_key: f.get('series') ? String(f.get('title')).trim().toLowerCase() : '', is_external: f.get('external') === 'on', visibility: f.get('private') === 'on' ? 'admin_only' : 'attendees' }
        go(async () => { const r = await createMeeting(p); if (r?.ok) { toast(r); onClose(); router.push(`/meetings/${r.id}`) } else setErr(r) })
      }}>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="mt-t">Meeting name</label><input id="mt-t" name="title" data-focus placeholder="Daily team meeting" className={inputClass} />{err?.field === 'title' && <p className="mt-1 text-sm text-bad">{err.message}</p>}</div>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="mt-l">Meeting link</label><input id="mt-l" name="link" inputMode="url" placeholder="https://meet.google.com/abc-defg-hij" className={inputClass} />
          <p className="mt-1 text-xs text-muted">Leave empty for an in-person meeting. Instant Meet calls are not seen by the CRM by themselves: paste the link here.</p>{err?.field === 'link' && <p className="mt-1 text-sm text-bad">{err.message}</p>}</div>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-line/50 p-1">{([['now', 'Starting now'], ['later', 'Later']] as const).map(([k, l]) => <button type="button" key={k} onClick={() => setWhen(k)} aria-pressed={when === k} className={`h-10 rounded-lg text-sm font-semibold ${when === k ? 'bg-surface shadow-card' : 'text-muted'}`}>{l}</button>)}</div>
        {when === 'later' && <input type="datetime-local" aria-label="Start time" value={at} onChange={(e) => setAt(e.target.value)} className={inputClass} />}
        <fieldset><legend className="mb-1.5 text-sm font-medium">Team members in this meeting</legend>
          <div className="flex flex-wrap gap-2">{people.filter((p) => p.id !== me.id).map((p) => <button type="button" key={p.id} onClick={() => setWho(who.includes(p.id) ? who.filter((x) => x !== p.id) : [...who, p.id])} aria-pressed={who.includes(p.id)} className={`min-h-11 rounded-full border px-3 text-sm font-medium ${who.includes(p.id) ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>{p.full_name}</button>)}</div></fieldset>
        <div><label className="mb-1 block text-sm font-medium" htmlFor="mt-e">Guests outside the team (emails, optional)</label><input id="mt-e" name="emails" inputMode="email" placeholder="guest@example.com" className={inputClass} /></div>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" name="series" className="size-5" /> This meeting repeats (same name every time)</label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" name="external" className="size-5" /> With students or outside people (note taker stays off unless you turn it on)</label>
        {me.role === 'admin' && <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" name="private" className="size-5" /> Only I can see the notes</label>}
        {err && !err.field && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
        <button disabled={busy} className={button() + ' w-full'}>{busy ? 'Adding…' : 'Add meeting'}</button>
      </form>
    </Sheet>
  )
}

function TeamMeeting({ people, me, onClose }: { people: Person[]; me: { id: string }; onClose: () => void }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [who, setWho] = useState<string[]>([]); const [title, setTitle] = useState('Daily team meeting'); const [link, setLink] = useState('')
  return (
    <Sheet title="Start team meeting" onClose={onClose}>
      {link ? <>
        <p className="mb-2 font-semibold">Room ready. Share this link:</p>
        <code className="mb-3 block break-all rounded-lg bg-tint p-3 text-sm">{link}</code>
        <div className="grid grid-cols-2 gap-2"><a href={link} target="_blank" rel="noreferrer" className={button()}>Join now</a><a href={`https://wa.me/?text=${encodeURIComponent(`Join the NaukriSala team meeting: ${link}`)}`} target="_blank" rel="noreferrer" className={button('secondary')}>Share on WhatsApp</a></div>
        <p className="mt-3 text-sm text-muted">On the meeting page, tap <b>Record</b> and choose “Online meeting sound” to make notes.</p>
      </> : <>
        <label className="mb-1 block text-sm font-medium" htmlFor="tm-t">Meeting name</label><input id="tm-t" value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass + ' mb-3'} />
        <p className="mb-1.5 text-sm font-medium">Who is joining</p>
        <div className="mb-4 flex flex-wrap gap-2">{people.filter((p) => p.id !== me.id).map((p) => <button type="button" key={p.id} onClick={() => setWho(who.includes(p.id) ? who.filter((x) => x !== p.id) : [...who, p.id])} aria-pressed={who.includes(p.id)} className={`min-h-11 rounded-full border px-3 text-sm font-medium ${who.includes(p.id) ? 'border-blue bg-tint text-blue-text' : 'border-line'}`}>{p.full_name}</button>)}</div>
        <button disabled={busy} onClick={() => go(async () => { const r = await startJitsiMeeting(title, who); if (r?.ok && r.id) { setLink(String(r.data)); router.prefetch(`/meetings/${r.id}`); router.refresh() } else toast(r) })} className={button() + ' w-full'}>{busy ? 'Creating…' : 'Create room'}</button>
        <p className="mt-2 text-xs text-muted">Free Jitsi room on your own server. Everyone joins from a browser or the Jitsi Meet app.</p>
      </>}
    </Sheet>
  )
}
