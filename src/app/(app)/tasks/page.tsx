import { ListChecks } from 'lucide-react'
import { Empty, PageHead } from '@/components/ui'

export const metadata = { title: 'Tasks' }
export default function Page() {
  return (
    <>
      <PageHead title="Tasks" />
      <Empty icon={<ListChecks size={24} />} title="Opens in Phase 4" text="Your tasks, and the work you assign to your team, will be here." action={{ href: '/', label: 'Go to Home' }} />
    </>
  )
}
