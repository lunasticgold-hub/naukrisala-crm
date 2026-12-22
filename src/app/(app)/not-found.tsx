import { SearchX } from 'lucide-react'
import { Empty } from '@/components/ui'

export default function NotFound() {
  return <Empty icon={<SearchX size={24} />} title="Not found" text="This page does not exist, or you do not have access to it." action={{ href: '/', label: 'Go to Home' }} />
}
