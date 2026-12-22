import { Contact } from 'lucide-react'
import { Empty, PageHead } from '@/components/ui'

export const metadata = { title: 'Leads' }
export default function Page() {
  return (
    <>
      <PageHead title="Leads" />
      <Empty icon={<Contact size={24} />} title="Opens in Phase 2" text="Every student lead, its stage and its full history will be here." action={{ href: '/', label: 'Go to Home' }} />
    </>
  )
}
