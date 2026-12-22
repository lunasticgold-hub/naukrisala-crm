import { ChartColumn } from 'lucide-react'
import { Empty, PageHead } from '@/components/ui'

export const metadata = { title: 'Reports' }
export default function Page() {
  return (
    <>
      <PageHead title="Reports" />
      <Empty icon={<ChartColumn size={24} />} title="Opens in Phase 5" text="Call, lead, task, demo and payment reports will be here." action={{ href: '/', label: 'Go to Home' }} />
    </>
  )
}
