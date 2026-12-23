import { Notifications } from '@/components/notifications'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Notifications' }
export const dynamic = 'force-dynamic'
export default async function Page() {
  await getMe()
  const { data, count } = await (await db()).from('notifications').select('*', { count: 'exact' }).order('id', { ascending: false }).limit(200)
  return <Notifications items={data ?? []} total={count ?? 0} />
}
