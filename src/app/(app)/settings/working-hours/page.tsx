import { Back } from '@/components/back'
import { WorkingHoursForm } from '@/components/settings-forms'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Working hours' }
export default async function Page() {
  await requireAdmin()
  const { data, error } = await (await db()).from('app_settings').select('value').eq('key', 'working_hours').single()
  if (error) throw new Error(error.message)
  return <><Back /><PageHead title="Working hours" sub="India time (IST)." /><div className="card max-w-xl p-5"><WorkingHoursForm value={data.value} /></div></>
}
