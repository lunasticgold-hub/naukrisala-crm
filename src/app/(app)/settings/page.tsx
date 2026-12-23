import { CalendarClock, ChevronRight, ClipboardList, Clock, Globe, MessageCircle, Network, PhoneCall, Server, Sparkles, Trash2, UserCog, Video } from 'lucide-react'
import Link from 'next/link'
import { ThemeButton } from '@/components/shell'
import { button, PageHead } from '@/components/ui'
import { ProfileForm } from '@/components/settings-forms'
import { getMe } from '@/lib/session'

export const metadata = { title: 'Settings' }
const ADMIN = [
  { href: '/settings/users', label: 'Team members', text: 'Add, edit or deactivate people. Set role, main manager and targets.', icon: UserCog },
  { href: '/settings/organisation', label: 'Organisation', text: 'Departments, job titles, second managers and dotted lines, planned roles, department numbers, progress rules.', icon: Network },
  { href: '/settings/schedule', label: 'Call booking', text: 'When the team can book a call with you, buffer, limits, approval, blocked time.', icon: CalendarClock },
  { href: '/settings/calling', label: 'Calling setup', text: 'Auto-assign, WhatsApp messages, caller script.', icon: PhoneCall },
  { href: '/settings/server', label: 'Free server', text: 'Health of the free server for WhatsApp, transcription and AI notes. ₹0 a month.', icon: Server },
  { href: '/settings/whatsapp', label: 'WhatsApp', text: 'Connect WhatsApp alerts, choose what is sent, delivery log.', icon: MessageCircle },
  { href: '/settings/website-leads', label: 'Website leads', text: 'Connect the website form and Google Sheet so leads arrive by themselves.', icon: Globe },
  { href: '/settings/note-taker', label: 'Note taker', text: 'NaukriSala Notes: auto-join, pause, removed series, email settings.', icon: Video },
  { href: '/settings/working-hours', label: 'Working hours', text: 'Used for the first-call time limit on new leads.', icon: Clock },
  { href: '/settings/audit', label: 'Audit log', text: 'Who changed what, and when.', icon: ClipboardList },
  { href: '/settings/brain-ai', label: 'Brain AI', text: 'Claude connection, model, message and money limits, usage, chat log.', icon: Sparkles },
  { href: '/settings/data', label: 'Data and Trash', text: 'Delete all sample data in one tap. Restore or permanently delete items.', icon: Trash2 },
]

export default async function Page() {
  const me = await getMe()
  return (
    <>
      <PageHead title="Settings" />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {me.role === 'admin' && (
          <section>
            <h2 className="mb-3 text-lg font-semibold">Admin panel</h2>
            <ul className="card divide-y divide-line">
              {ADMIN.map(({ href, label, text, icon: Icon }) => (
                <li key={href}><Link href={href} className="flex items-center gap-3 p-4 hover:bg-tint/60"><Icon size={20} strokeWidth={1.8} className="shrink-0 text-blue-text" /><span className="flex-1"><span className="block font-semibold">{label}</span><span className="block text-sm text-muted">{text}</span></span><ChevronRight size={18} className="shrink-0 text-muted" /></Link></li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h2 className="mb-3 text-lg font-semibold">My profile</h2>
          <div className="card p-5"><ProfileForm me={me} /></div>
          <div className="mt-4 flex flex-wrap gap-2"><Link href="/change-password" className={button('secondary', 'sm')}>Change password</Link><ThemeButton wide />{me.role !== 'admin' && <Link href="/settings/data" className={button('secondary', 'sm')}><Trash2 size={18} /> Trash</Link>}</div>
        </section>
      </div>
    </>
  )
}
