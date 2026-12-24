import { showLogin } from '@/lib/format'
import { Bell, BellRing, CalendarClock, ChartColumn, ChevronRight, Clapperboard, ClipboardCheck, ClipboardPen, Contact, LayoutGrid, LogOut, MessageCircle, Phone, Settings, Trash2, UserCog, Video } from 'lucide-react'
import { db } from '@/lib/supabase'
import Link from 'next/link'
import { Avatar, RolePill } from '@/components/ui'
import { getAreas } from '@/lib/areas'
import { getMe } from '@/lib/session'

export const metadata = { title: 'More' }
export default async function Page() {
  const me = await getMe()
  const c = await db()
  const [{ data: calling }, { data: wa }, areas] = await Promise.all([c.rpc('in_calling_me'), c.rpc('wa_state'), getAreas()])
  const items = [
    ...(me.role === 'admin' ? [{ href: '/tasks/review', label: 'Review queue', icon: ClipboardCheck }] : []),
    ...(calling ? [{ href: '/call', label: 'Call queue', icon: Phone }, { href: '/leads', label: 'Leads', icon: Contact }] : []),
    ...((wa as { use?: boolean } | null)?.use ? [{ href: '/whatsapp', label: 'WhatsApp chats', icon: MessageCircle }] : []),
    ...('content' in areas ? [{ href: '/content', label: 'Content Studio', icon: Clapperboard }] : []),
    ...('job_alerts' in areas ? [{ href: '/job-alerts', label: 'Job Alerts', icon: BellRing }] : []),
    me.role === 'caller' ? { href: '/my-department', label: 'My Department', icon: LayoutGrid } : { href: '/departments', label: 'Departments', icon: LayoutGrid },
    { href: '/schedule', label: me.role === 'admin' ? 'Schedule: founder calls' : 'Book a call with Abhigyan', icon: CalendarClock },
    { href: '/updates', label: 'Daily update', icon: ClipboardPen },
    { href: '/meetings', label: 'Meetings', icon: Video },
    ...(me.role === 'admin' ? [{ href: '/settings/users', label: 'Manage team members', icon: UserCog }] : []),
    ...(me.role !== 'caller' ? [{ href: '/reports', label: 'Reports', icon: ChartColumn }] : []),
    { href: '/notifications', label: 'Notifications', icon: Bell },
    { href: '/settings/data', label: me.role === 'admin' ? 'Data and Trash' : 'Trash', icon: Trash2 },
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
