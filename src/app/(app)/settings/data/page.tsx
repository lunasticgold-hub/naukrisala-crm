import { after } from 'next/server'
import { Back } from '@/components/back'
import { SampleData, SampleLeads } from '@/components/settings-forms'
import { SampleCleanup, Trash } from '@/components/trash-ui'
import { PageHead } from '@/components/ui'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import { clearPurgedFiles, type TrashItem } from '@/lib/trash-actions'

export const metadata = { title: 'Data and Trash' }
export const dynamic = 'force-dynamic'
export default async function Page() {
  const me = await getMe(); const admin = me.role === 'admin'
  const c = await db()
  const [{ data: items }, { data: counts }, { count: users }] = await Promise.all([
    c.rpc('trash_list'), admin ? c.rpc('admin_sample_preview') : Promise.resolve({ data: null }),
    admin ? c.from('users').select('id', { count: 'exact', head: true }).eq('is_sample', true) : Promise.resolve({ count: 0 }),
  ])
  if (admin) after(() => clearPurgedFiles().catch(() => {}))
  const s = (counts ?? {}) as Record<string, number>
  return (
    <div className="mx-auto max-w-3xl">
      <Back />
      <PageHead title={admin ? 'Data and Trash' : 'Trash'} sub={admin ? 'Everything deleted waits here for 30 days, then it is removed for good.' : me.role === 'manager' ? 'Leads and tasks deleted in your team, and your own items. Restore within 30 days.' : 'Items you deleted. Restore within 30 days.'} />
      <div className="space-y-6">
        {admin && <SampleCleanup counts={s} />}
        <Trash items={(items ?? []) as TrashItem[]} admin={admin} />
        {admin && <details className="card"><summary className="flex min-h-14 items-center px-5 font-semibold">Test users and test leads</summary>
          <div className="space-y-5 border-t border-line p-5">
            <div><p className="mb-3 text-sm">{users ? `There are ${users} sample users. They carry an amber "Sample" label everywhere.` : 'Add one sample Manager and two sample Members to test what each role can see.'}</p><SampleData count={users ?? 0} /></div>
            {!s.leads && <div><p className="mb-3 text-sm">Sample leads are named “[Sample] …” and always marked as sample, so the button above can remove them.</p><SampleLeads count={0} /></div>}
          </div></details>}
      </div>
    </div>
  )
}
