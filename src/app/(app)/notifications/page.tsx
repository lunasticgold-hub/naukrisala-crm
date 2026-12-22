import { Bell } from 'lucide-react'
import { Empty, PageHead } from '@/components/ui'

export const metadata = { title: 'Notifications' }
export default function Page() {
  return (
    <>
      <PageHead title="Notifications" />
      <Empty icon={<Bell size={24} />} title="Opens in Phase 5" text="New leads, due follow-ups and task updates will be listed here." action={{ href: '/', label: 'Go to Home' }} />
    </>
  )
}
