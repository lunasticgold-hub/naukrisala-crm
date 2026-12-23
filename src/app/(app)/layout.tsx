import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { Shell } from '@/components/shell'
import { getAreas } from '@/lib/areas'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await getMe()
  if (me.must_change_password) redirect('/change-password')
  const client = await db()
  const [{ data: people }, , { count: unread }, { count: pending }] = await Promise.all([
    client.rpc('team_directory'),
    client.rpc('touch_last_seen'),
    client.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
    me.role === 'admin' ? client.from('tasks').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending') : Promise.resolve({ count: 0 }),
  ])
  const { data: calling } = me.role === 'caller' ? await client.rpc('in_calling_me') : { data: true }
  const [{ data: wa }, areas] = await Promise.all([client.rpc('wa_state'), getAreas()])
  return <Shell areas={areas} wa={wa as { use: boolean; todo: number } | null} me={me} people={(people ?? []) as { id: string; full_name: string; role: 'admin' | 'manager' | 'caller' }[]} calling={Boolean(calling)} unread={unread ?? 0} pending={pending ?? 0} collapsed={(await cookies()).get('crm_sidebar')?.value === 'closed'}>{children}</Shell>
}
