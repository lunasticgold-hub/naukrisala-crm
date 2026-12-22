import { Back } from '@/components/back'
import { WebsiteLeads } from '@/components/website-leads'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Website leads' }
export default async function Page() {
  await requireAdmin()
  const { data: has } = await (await db()).rpc('webhook_configured')
  const site = process.env.SITE_URL ?? 'https://naukrisala-crm.vercel.app'
  return <><Back /><PageHead title="Website leads" sub="New enquiries from naukrisala.in and Google Sheets land in Leads as New, get a caller by round-robin, and duplicates are never created." /><WebsiteLeads endpoint={`${site}/api/leads`} hasKey={Boolean(has)} /></>
}
