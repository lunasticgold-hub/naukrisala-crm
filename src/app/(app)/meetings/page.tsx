import { MeetingsList } from '@/components/meetings-list'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { BotState } from '@/lib/note-bot'
import type { Attendee, Meeting, NoteTaker, Notes } from '@/lib/meetings'
import { calendarEvents } from '@/lib/free-actions'

export const metadata = { title: 'Meetings' }
export const dynamic = 'force-dynamic'
export default async function Page() {
  const me = await getMe()
  const c = await db()
  const [{ data: meetings }, { data: att }, { data: notes }, { data: tasks }, { data: setting }, { data: people }] = await Promise.all([
    c.from('meetings').select('*').order('starts_at', { ascending: false }).limit(300).returns<Meeting[]>(),
    c.from('meeting_attendees').select('*').returns<Attendee[]>(),
    c.from('meeting_notes').select('meeting_id, summary, transcript').returns<Pick<Notes, 'meeting_id' | 'summary' | 'transcript'>[]>(),
    c.from('tasks').select('source_meeting_id, approval_status').not('source_meeting_id', 'is', null),
    c.from('app_settings').select('value').eq('key', 'note_taker').maybeSingle(),
    c.rpc('team_directory'),
  ])
  const { data: google } = me.role === 'admin' ? await c.rpc('google_status') : { data: null }
  const [{ data: aiReady }, { data: bot }] = await Promise.all([c.rpc('notes_ready'), c.rpc('note_bot_state')])
  const cal = google ? await calendarEvents() : null
  const counts: Record<string, { proposed: number; approved: number }> = {}
  for (const t of tasks ?? []) { const k = t.source_meeting_id as string; counts[k] ??= { proposed: 0, approved: 0 }; if (t.approval_status === 'pending') counts[k].proposed++; else if (t.approval_status === 'approved') counts[k].approved++ }
  return <MeetingsList meetings={meetings ?? []} attendees={att ?? []} notes={notes ?? []} counts={counts} settings={(setting?.value ?? {}) as NoteTaker}
    people={(people ?? []) as { id: string; full_name: string; role: string }[]} me={{ id: me.id, role: me.role }}
    bot={(bot ?? { on: false, online: false }) as BotState} calendar={cal} aiReady={aiReady === true} />
}
