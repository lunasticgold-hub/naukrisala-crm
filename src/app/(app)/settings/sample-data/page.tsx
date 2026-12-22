import { Back } from '@/components/back'
import { SampleData } from '@/components/settings-forms'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Sample data' }
export default async function Page() {
  await requireAdmin()
  const { count } = await (await db()).from('users').select('id', { count: 'exact', head: true }).eq('is_sample', true)
  return (
    <>
      <Back />
      <PageHead title="Sample data" />
      <div className="card max-w-xl p-5">
        <p className="mb-5">{count ? `There are ${count} sample users in the CRM. They carry an amber "Sample" label everywhere.` : 'Add one sample Manager and two sample Callers to test what each role can see. You can clear them in one tap.'}</p>
        <SampleData count={count ?? 0} />
      </div>
    </>
  )
}
