import { Back } from '@/components/back'
import { FounderSettingsForm } from '@/components/settings-workspace'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { FounderSettings } from '@/lib/workspace'

export const metadata = { title: 'Call booking' }
export default async function Page() {
  await requireAdmin()
  const { data } = await (await db()).rpc('founder_public')
  return (<><Back /><PageHead title="Call booking" sub="When the team can book a call with you. Times are in India time (IST)." /><FounderSettingsForm fs={data as FounderSettings} /></>)
}
