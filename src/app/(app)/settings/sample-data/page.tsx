import { Back } from '@/components/back'
import { SampleData, SampleLeads } from '@/components/settings-forms'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Sample data' }
export default async function Page() {
  await requireAdmin()
  const c = await db()
  const { count } = await c.from('users').select('id', { count: 'exact', head: true }).eq('is_sample', true)
  const { count: leads } = await c.from('leads').select('id', { count: 'exact', head: true }).eq('is_sample', true)
  return (
    <>
      <Back />
      <PageHead title="Sample data" />
      <div className="card max-w-xl p-5">
        <p className="mb-5">{count ? `There are ${count} sample users in the CRM. They carry an amber "Sample" label everywhere.` : 'Add one sample Manager and two sample Callers to test what each role can see. You can clear them in one tap.'}</p>
        <SampleData count={count ?? 0} />
      </div>
      <div className="card mt-4 max-w-xl p-5">
        <p className="mb-5">Sample leads are named “[Sample] ...” with numbers starting +91 90000, spread across stages and given to your callers. Remove them in one tap before go-live.</p>
        <SampleLeads count={leads ?? 0} />
      </div>
    </>
  )
}
