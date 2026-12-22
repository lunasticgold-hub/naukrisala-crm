import { showLogin } from '@/lib/format'
import { Bell, ChartColumn, ChevronRight, ClipboardCheck, ClipboardPen, LogOut, Settings, UserCog, Users, Video } from 'lucide-react'
import Link from 'next/link'
import { Avatar, RolePill } from '@/components/ui'
import { getMe } from '@/lib/session'

export const metadata = { title: 'More' }
export default async function Page() {
  const me = await getMe()
  const items = [
    ...(me.role === 'admin' ? [{ href: '/tasks/review', label: 'Review queue', icon: ClipboardCheck }] : []),
    { href: '/updates', label: 'Daily update', icon: ClipboardPen },
    { href: '/meetings', label: 'Meetings', icon: Video },
    ...(me.role !== 'caller' ? [{ href: '/team', label: 'Team', icon: Users }] : []),
    ...(me.role === 'admin' ? [{ href: '/settings/users', label: 'Manage team members', icon: UserCog }] : []),
    ...(me.role !== 'caller' ? [{ href: '/reports', label: 'Reports', icon: ChartColumn }] : []),
    { href: '/notifications', label: 'Notifications', icon: Bell },
    { href: '/settings', label: 'Settings', icon: Settings },
  ]
  return (
    <div className="mx-auto max-w-md space-y-4">
      <Link href={`/team/${me.id}`} className="card flex items-center gap-3 p-4"><Avatar name={me.full_name} size={48} /><span className="min-w-0 flex-1"><span className="block truncate text-lg font-semibold">{me.full_name}</span><span className="block truncate text-sm text-muted">{showLogin(me.email)}</span></span><RolePill role={me.role} /></Link>
      <ul className="card divide-y divide-line">
        {items.map(({ href, label, icon: Icon }) => <li key={href}><Link href={href} className="flex h-14 items-center gap-3 px-4 font-medium"><Icon size={20} strokeWidth={1.8} className="text-blue-text" /><span className="flex-1">{label}</span><ChevronRight size={18} className="text-muted" /></Link></li>)}
      </ul>
      <form action="/auth/signout" method="post" className="card"><button className="flex h-14 w-full items-center gap-3 px-4 font-medium text-bad"><LogOut size={20} strokeWidth={1.8} /> Log out</button></form>
    </div>
  )
}
