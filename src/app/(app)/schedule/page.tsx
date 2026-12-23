import { ScheduleView } from '@/components/schedule-view'
import Link from 'next/link'
import { contentDays, DayList } from '@/components/content-days'
import { getAreas } from '@/lib/areas'
import type { Item } from '@/lib/content'
import { googleReady, linkGoogleServer } from '@/lib/google'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Dir, FounderCall, FounderSettings } from '@/lib/workspace'

export const metadata = { title: 'Schedule' }
export default async function Page({ searchParams }: { searchParams: Promise<{ book?: string; call?: string; google?: string }> }) {
  const me = await getMe()
  if (me.role === 'admin') await linkGoogleServer()
  const { book, call, google } = await searchParams
  const c = await db()
  const [{ data: fs }, { data: calls }, { data: people }, { data: tasks }, { data: blocks }, { data: g }] = await Promise.all([
    c.rpc('founder_public'), c.from('founder_calls').select('*').order('starts_at', { ascending: false }).limit(200).returns<FounderCall[]>(), c.rpc('team_directory'),
    c.from('tasks').select('id,title').eq('assignee_id', me.id).in('status', ['todo', 'in_progress', 'blocked']).in('approval_status', ['not_required', 'approved']).limit(50),
    me.role === 'admin' ? c.from('founder_blocks').select('*').gte('ends_at', new Date().toISOString()).order('starts_at') : Promise.resolve({ data: [] }),
    me.role === 'admin' ? c.rpc('google_status') : Promise.resolve({ data: null }),
  ])
  const areas = await getAreas()
  const soon = new Date(Date.now() + 14 * 864e5).toISOString()
  const { data: content } = 'content' in areas ? await c.from('content_items').select('*').in('status', ['assigned', 'in_progress', 'changes_requested', 'submitted', 'production_approved', 'final_approved', 'scheduled']).returns<Item[]>() : { data: [] }
  const days = contentDays(content ?? []).filter((d) => d.at < soon).slice(0, 20)
  return <><ScheduleView me={{ id: me.id, role: me.role }} fs={fs as FounderSettings} calls={calls ?? []} people={((people ?? []) as Dir[]).map((p) => ({ id: p.id, full_name: p.full_name, role: p.role }))}
    tasks={tasks ?? []} blocks={blocks ?? []} startBook={book === '1'} startCall={call && /^[0-9a-f-]{36}$/.test(call) ? call : undefined}
    googleReady={googleReady()} gmsg={me.role === 'admin' && google ? google : ''}
    googleOk={Boolean(g && String((g as { scopes?: string }).scopes ?? '').includes('calendar'))} />
    {days.length > 0 && <section className="mt-6"><div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">Content dates</h2><Link href="/content?tab=calendar" className="text-sm font-semibold text-blue-text">Open calendar</Link></div><DayList days={days} /></section>}</>
}
