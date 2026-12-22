import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { Shell } from '@/components/shell'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await getMe()
  if (me.must_change_password) redirect('/change-password')
  const client = await db()
  const [{ data: people }, , { count: unread }, { count: pending }] = await Promise.all([
    client.from('users').select('id, full_name, email, role').eq('is_active', true).order('full_name'),
    client.rpc('touch_last_seen'),
    client.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null),
    me.role === 'admin' ? client.from('tasks').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending') : Promise.resolve({ count: 0 }),
  ])
  return <Shell me={me} people={people ?? []} unread={unread ?? 0} pending={pending ?? 0} collapsed={(await cookies()).get('crm_sidebar')?.value === 'closed'}>{children}</Shell>
}
