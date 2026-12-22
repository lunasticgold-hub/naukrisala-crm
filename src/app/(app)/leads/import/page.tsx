import { ImportLeads } from '@/components/import-leads'
import { getMe } from '@/lib/session'
import { redirect } from 'next/navigation'

export const metadata = { title: 'Import leads' }
export default async function Page() {
  const me = await getMe()
  if (me.role === 'caller') redirect('/leads')
  return <ImportLeads />
}
