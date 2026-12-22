import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { Shell } from '@/components/shell'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'

export default async function Layout({ children }: { children: React.ReactNode }) {
  const me = await getMe()
  if (me.must_change_password) redirect('/change-password')
  const client = await db()
  const [{ data: people }] = await Promise.all([
    client.from('users').select('id, full_name, email, role').eq('is_active', true).order('full_name'),
    client.rpc('touch_last_seen'),
  ])
  return <Shell me={me} people={people ?? []} collapsed={(await cookies()).get('crm_sidebar')?.value === 'closed'}>{children}</Shell>
}
