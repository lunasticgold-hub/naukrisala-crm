import { ScheduleView } from '@/components/schedule-view'
import { googleReady } from '@/lib/google'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Dir, FounderCall, FounderSettings } from '@/lib/workspace'

export const metadata = { title: 'Schedule' }
export default async function Page({ searchParams }: { searchParams: Promise<{ book?: string; call?: string; google?: string }> }) {
  const me = await getMe()
  const { book, call, google } = await searchParams
  const c = await db()
  const [{ data: fs }, { data: calls }, { data: people }, { data: tasks }, { data: blocks }, { data: g }] = await Promise.all([
    c.rpc('founder_public'), c.from('founder_calls').select('*').order('starts_at', { ascending: false }).limit(200).returns<FounderCall[]>(), c.rpc('team_directory'),
    c.from('tasks').select('id,title').eq('assignee_id', me.id).in('status', ['todo', 'in_progress', 'blocked']).in('approval_status', ['not_required', 'approved']).limit(50),
    me.role === 'admin' ? c.from('founder_blocks').select('*').gte('ends_at', new Date().toISOString()).order('starts_at') : Promise.resolve({ data: [] }),
    me.role === 'admin' ? c.rpc('google_status') : Promise.resolve({ data: null }),
  ])
  return <ScheduleView me={{ id: me.id, role: me.role }} fs={fs as FounderSettings} calls={calls ?? []} people={((people ?? []) as Dir[]).map((p) => ({ id: p.id, full_name: p.full_name, role: p.role }))}
    tasks={tasks ?? []} blocks={blocks ?? []} startBook={book === '1'} startCall={call && /^[0-9a-f-]{36}$/.test(call) ? call : undefined}
    googleReady={googleReady()} gmsg={me.role === 'admin' && google ? google : ''}
    googleOk={Boolean(g && String((g as { scopes?: string }).scopes ?? '').includes('calendar'))} />
}
