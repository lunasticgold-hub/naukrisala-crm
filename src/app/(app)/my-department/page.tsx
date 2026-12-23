import { ChevronRight, LayoutGrid } from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Empty, PageHead } from '@/components/ui'
import { getMe } from '@/lib/session'
import { getDepts, getMyDepts } from '@/lib/workspace-data'

export const metadata = { title: 'My Department' }
export default async function Page() {
  const me = await getMe()
  const [depts, mine] = await Promise.all([getDepts(), getMyDepts(me.id)])
  const list = depts.filter((d) => mine.some((m) => m.department_id === d.id))
  if (list.length === 1) redirect(`/departments/${list[0].id}`)
  return (
    <>
      <PageHead title="My Department" />
      {!list.length ? <Empty icon={<LayoutGrid size={24} />} title="No department yet" text="Admin adds you to a department in Settings. Your tasks and progress work as usual." action={{ href: '/tasks', label: 'My tasks' }} />
        : <ul className="grid gap-3 sm:grid-cols-2">{list.map((d) => <li key={d.id}><Link href={`/departments/${d.id}`} className="card flex min-h-16 items-center gap-3 p-4 hover:border-blue"><span aria-hidden className="size-3 rounded-full" style={{ background: d.colour }} /><span className="flex-1 font-semibold">{d.name}</span><ChevronRight size={18} className="text-muted" /></Link></li>)}</ul>}
    </>
  )
}
