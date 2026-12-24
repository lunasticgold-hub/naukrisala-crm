import { notFound } from 'next/navigation'
import { MeetingPage } from '@/components/meeting-page'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Task } from '@/lib/leads'
import type { BotState, Run } from '@/lib/note-bot'
import type { Attendee, Meeting, NoteTaker, Notes } from '@/lib/meetings'

export const dynamic = 'force-dynamic'
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const me = await getMe()
  const c = await db()
  const { data: m } = await c.from('meetings').select('*').eq('id', id).maybeSingle<Meeting>()
  if (!m) notFound()
  const [{ data: att }, { data: notes }, { data: tasks }, { data: emails }, { data: setting }, { data: people }, { data: lead }, { data: jobs }, { data: google }, { data: aiReady }, { data: bot }, { data: visit }] = await Promise.all([
    c.from('meeting_attendees').select('*').eq('meeting_id', id).returns<Attendee[]>(),
    c.from('meeting_notes').select('*').eq('meeting_id', id).maybeSingle<Notes>(),
    c.from('tasks').select('*').eq('source_meeting_id', id).order('created_at').returns<Task[]>(),
    c.from('meeting_emails').select('*').eq('meeting_id', id).order('id', { ascending: false }),
    c.from('app_settings').select('value').eq('key', 'note_taker').maybeSingle(),
    c.rpc('team_directory'),
    m.lead_id ? c.from('leads').select('id, full_name').eq('id', m.lead_id).maybeSingle() : Promise.resolve({ data: null }),
    c.from('meeting_jobs').select('id, status, stage, progress, error, created_at, duration_s, partial, source, parts_n, part_at, next_run_at').eq('meeting_id', id).order('created_at', { ascending: false }).limit(5),
    c.rpc('google_status'), c.rpc('notes_ready'), c.rpc('note_bot_state'),
    c.from('note_bot_runs').select('id, state, why, join_at, until, partial, left_n, lost, timeline').eq('meeting_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle<Run>(),
  ])
  return <MeetingPage bot={(bot ?? { on: false, online: false }) as BotState} visit={visit} m={m} attendees={att ?? []} notes={notes} tasks={tasks ?? []} emails={emails ?? []} settings={(setting?.value ?? {}) as NoteTaker}
    people={(people ?? []) as { id: string; full_name: string; role: string }[]} lead={lead} me={{ id: me.id, role: me.role, name: me.full_name, email: me.email }}
    site={process.env.SITE_URL ?? 'https://naukrisala-crm.vercel.app'} jobs={(jobs ?? []) as never} google={Boolean(google)} aiReady={aiReady === true} />
}
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { data } = /^[0-9a-f-]{36}$/.test(id) ? await (await db()).from('meetings').select('title').eq('id', id).maybeSingle() : { data: null }
  return { title: data?.title ?? 'Meeting' }
}
