import { Phone } from 'lucide-react'
import { Empty, PageHead } from '@/components/ui'

export const metadata = { title: 'Call queue' }
export default function Page() {
  return (
    <>
      <PageHead title="Call queue" />
      <Empty icon={<Phone size={24} />} title="Opens in Phase 3" text="Your next lead to call, the caller script and call results will be here." action={{ href: '/', label: 'Go to Home' }} />
    </>
  )
}
