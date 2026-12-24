'use client'

import { Bell, BellRing, Brain, CalendarClock, ChartColumn, Clapperboard, ClipboardCheck, ClipboardPen, FilePlus2, House, LayoutGrid, Video, ListChecks, LogOut, Menu, MessageCircle, Moon, PanelLeftClose, PanelLeftOpen, Phone, Plus, Search, Settings, Sparkles, Sun, Users, Contact, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { setTheme } from '@/lib/actions'
import { ROLE_LABEL, type Role } from '@/lib/types'
import { Sheet, ToastProvider } from './client'
import { BrainProvider, useBrain } from './brain-chat'
import { AddTask } from './lead-forms'
import { OutboxPill } from './outbox-pill'
import { Avatar, button, Logo, RolePill } from './ui'

type Person = { id: string; full_name: string; email?: string; role: Role }
type Item = { href: string; label: string; icon: LucideIcon; roles?: Role[]; calling?: boolean; wa?: boolean; area?: string }
const NAV: Item[] = [
  { href: '/', label: 'Home', icon: House },
  { href: '/tasks/review', label: 'Review queue', icon: ClipboardCheck, roles: ['admin'] },
  { href: '/leads', label: 'Leads', icon: Contact, calling: true },
  { href: '/call', label: 'Call queue', icon: Phone, calling: true },
  { href: '/whatsapp', label: 'WhatsApp chats', icon: MessageCircle, wa: true },
  { href: '/tasks', label: 'Tasks', icon: ListChecks },
  { href: '/content', label: 'Content Studio', icon: Clapperboard, area: 'content' },
  { href: '/job-alerts', label: 'Job Alerts', icon: BellRing, area: 'job_alerts' },
  { href: '/departments', label: 'Departments', icon: LayoutGrid, roles: ['admin', 'manager'] },
  { href: '/people', label: 'People', icon: Users, roles: ['admin', 'manager'] },
  { href: '/team', label: 'My progress', icon: ChartColumn, roles: ['caller'] },
  { href: '/my-department', label: 'My Department', icon: LayoutGrid, roles: ['caller'] },
  { href: '/brain', label: 'Brain', icon: Brain },
  { href: '/schedule', label: 'Schedule', icon: CalendarClock },
  { href: '/updates', label: 'Daily update', icon: ClipboardPen },
  { href: '/meetings', label: 'Meetings', icon: Video },
  { href: '/reports', label: 'Reports', icon: ChartColumn, roles: ['admin', 'manager'] },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/settings', label: 'Settings', icon: Settings },
]
/** Workspaces that only some people have. Missing = no access; the number is what waits for them. */
export type Areas = Record<string, number>
const allowed = (n: Item, role: Role, calling: boolean, areas: Areas) => (!n.roles || n.roles.includes(role)) && (!n.calling || calling) && (!n.area || n.area in areas)
const isOn = (path: string, href: string) => (href === '/' ? path === '/' : href === '/tasks' ? path === '/tasks' : href === '/people' ? path === '/people' || path.startsWith('/team') : href === '/my-department' ? path === href || path.startsWith('/departments/') : path === href || path.startsWith(href + '/'))
const Badge = ({ n, tone = 'bg-bad' }: { n: number; tone?: string }) => (n > 0 ? <span className={`ml-auto min-w-5 rounded-full px-1.5 text-center text-xs font-bold leading-5 text-white ${tone}`}>{n > 99 ? '99+' : n}</span> : null)

export function Shell({ me, people, collapsed: start, unread = 0, pending = 0, calling = true, wa = null, areas = {}, children }: { areas?: Areas; wa?: { use: boolean; todo: number } | null; me: Person; people: Person[]; collapsed: boolean; unread?: number; pending?: number; calling?: boolean; children: ReactNode }) {
  const path = usePathname()
  const [collapsed, setCollapsed] = useState(start)
  const [searching, setSearching] = useState(false)
  const [quick, setQuick] = useState<'menu' | 'task' | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching(true) }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const toggle = () => {
    document.cookie = `crm_sidebar=${collapsed ? 'open' : 'closed'};path=/;max-age=34560000;samesite=lax`
    setCollapsed(!collapsed)
  }
  // Tablets always get the icon sidebar. Laptops follow the person's choice.
  const wide = collapsed ? 'lg:w-16' : 'lg:w-60'
  const label = collapsed ? 'hidden' : 'hidden lg:inline'

  return (
    <ToastProvider><BrainProvider>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-3">Skip to content</a>
      <div className="flex min-h-dvh">
        <aside className={`sticky top-0 hidden h-dvh w-16 shrink-0 flex-col border-r border-line bg-surface sm:flex ${wide}`}>
          <div className={`flex h-16 items-center ${collapsed ? 'justify-center' : 'justify-center lg:justify-between lg:pl-5 lg:pr-2'}`}>
            <Link href="/" aria-label="NaukriSala CRM, Home">
              <span className={collapsed ? 'hidden' : 'hidden lg:block'}><Logo /></span>
              <span className={collapsed ? '' : 'lg:hidden'}><Logo compact /></span>
            </Link>
            {!collapsed && <button onClick={toggle} aria-label="Make sidebar smaller" title="Make sidebar smaller" className="hidden size-11 items-center justify-center rounded-lg text-muted hover:bg-tint lg:flex"><PanelLeftClose size={20} strokeWidth={1.8} /></button>}
          </div>
          <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-2 py-2">
            {NAV.filter((n) => allowed(n, me.role, calling, areas) && (!n.wa || wa?.use)).map(({ href, label: text, icon: Icon, area }) => (
              <Link key={href} href={href} title={text} aria-current={isOn(path, href) ? 'page' : undefined}
                className={`flex h-11 items-center gap-3 rounded-[10px] text-[15px] font-medium ${collapsed ? 'justify-center' : 'justify-center lg:justify-start lg:px-3'} ${isOn(path, href) ? 'bg-tint text-blue-text' : 'text-ink/80 hover:bg-tint/60'}`}>
                <span className="relative"><Icon size={20} strokeWidth={1.8} />{collapsed && (href === '/tasks/review' ? pending : href === '/notifications' ? unread : href === '/whatsapp' ? wa?.todo ?? 0 : area ? areas[area] : 0) > 0 && <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-bad" />}</span><span className={label}>{text}</span>
                {!collapsed && <span className="hidden lg:contents">{href === '/tasks/review' ? <Badge n={pending} tone="bg-violet-600" /> : href === '/notifications' ? <Badge n={unread} /> : href === '/whatsapp' ? <Badge n={wa?.todo ?? 0} tone="bg-ok" /> : area ? <Badge n={areas[area]} tone="bg-violet-600" /> : null}</span>}
                <span className={`sr-only ${collapsed ? "" : "lg:hidden"}`}>{text}</span>
              </Link>
            ))}
          </nav>
          {collapsed && <button onClick={toggle} aria-label="Make sidebar bigger" title="Make sidebar bigger" className="mx-auto hidden size-11 items-center justify-center rounded-lg text-muted hover:bg-tint lg:flex"><PanelLeftOpen size={20} strokeWidth={1.8} /></button>}
          <Link href={`/team/${me.id}`} title={me.full_name} className={`flex items-center gap-3 border-t border-line p-3 hover:bg-tint/60 ${collapsed ? 'justify-center' : 'justify-center lg:justify-start'}`}>
            <Avatar name={me.full_name} size={36} />
            <span className={`min-w-0 ${collapsed ? 'hidden' : 'hidden lg:block'}`}><span className="block truncate text-sm font-semibold">{me.full_name}</span><span className="block text-xs text-muted">{ROLE_LABEL[me.role]}</span></span>
          </Link>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center gap-1 border-b border-line bg-surface px-4 sm:px-6">
            <Link href="/" className="mr-auto flex h-11 shrink-0 items-center sm:hidden" aria-label="NaukriSala CRM, Home"><Logo /></Link>
            <button onClick={() => setSearching(true)} className="mr-auto hidden h-11 w-full max-w-sm items-center gap-2 rounded-[10px] border border-line bg-bg px-3.5 text-left text-sm text-muted sm:flex">
              <Search size={18} strokeWidth={1.8} /> {me.role === 'caller' ? 'Search screens' : 'Search people and screens'} <kbd className="ml-auto hidden rounded border border-line bg-surface px-1.5 font-sans text-xs lg:inline">Ctrl K</kbd>
            </button>
            <button onClick={() => setSearching(true)} aria-label="Search" className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-tint sm:hidden"><Search size={20} strokeWidth={1.8} /></button>
            {me.role === 'admin' && path !== '/team' && path !== '/settings/users' && <Link href="/settings/users?add=1" className={button('primary', 'sm') + ' max-sm:hidden sm:ml-3'}><Plus size={18} /> Add member</Link>}
            <AskButton />
            <OutboxPill />
            <span className="max-sm:hidden"><ThemeButton /></span>
            <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} title="Notifications" className="relative flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-tint"><Bell size={20} strokeWidth={1.8} />{unread > 0 && <span className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-bad px-1 text-center text-[10px] font-bold leading-4 text-white">{unread > 9 ? '9+' : unread}</span>}</Link>
            <form action="/auth/signout" method="post" className="max-sm:hidden"><button aria-label="Log out" title="Log out" className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-tint"><LogOut size={20} strokeWidth={1.8} /></button></form>
          </header>
          <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 sm:px-6 sm:pb-10 sm:pt-7">{children}</main>
        </div>
      </div>
      <BottomNav path={path} pending={pending} member={me.role === 'caller'} />
      <button onClick={() => setQuick('menu')} aria-label="Quick add: task, daily update, call with Abhigyan, Brain page" title="Quick add"
        className={`${path === '/whatsapp' || path === '/job-alerts' || path.startsWith('/content/') ? '!hidden ' : path === '/call' || path.startsWith('/leads/') ? 'max-sm:hidden ' : ''}fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-30 flex size-14 items-center justify-center rounded-full bg-blue text-on-blue shadow-lg hover:bg-blue-press sm:bottom-6 sm:right-6`}><Plus size={26} strokeWidth={2.2} /></button>
      {quick === 'menu' && <QuickAdd role={me.role} calling={calling} onTask={() => setQuick('task')} onClose={() => setQuick(null)} />}
      {quick === 'task' && <AddTask people={people.map((p) => ({ ...p, is_active: true }))} meId={me.id} meRole={me.role} adminName={people.find((p) => p.role === 'admin')?.full_name.split(' ')[0]} onClose={() => setQuick(null)} />}
      {searching && <Palette people={people} role={me.role} calling={calling} areas={areas} onClose={() => setSearching(false)} />}
    </BrainProvider></ToastProvider>
  )
}
function AskButton() {
  const brain = useBrain()
  return <button onClick={() => brain({})} aria-label="Ask Brain" title="Ask Brain" className="flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-blue-text hover:bg-tint"><Sparkles size={20} strokeWidth={1.8} /><span className="max-md:sr-only">Ask Brain</span></button>
}

function BottomNav({ path, pending, member }: { path: string; pending: number; member: boolean }) {
  const more = ['/more', '/reports', '/notifications', '/settings', '/meetings', '/updates', '/departments', '/my-department', '/schedule', '/leads', '/call', '/whatsapp', '/content', '/hr', '/teaching'].some((h) => isOn(path, h))
  const tab = (href: string, text: string, Icon: LucideIcon, on: boolean, n = 0) => (
    <Link href={href} aria-current={on ? 'page' : undefined} aria-label={n ? `${text}, ${n} waiting for review` : undefined} className={`relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium ${on ? 'text-blue-text' : 'text-muted'}`}><Icon size={22} strokeWidth={1.8} />{text}
      {n > 0 && <span className="absolute left-1/2 top-2 ml-2 min-w-4 rounded-full bg-violet-600 px-1 text-center text-[10px] font-bold leading-4 text-white">{n > 9 ? '9+' : n}</span>}</Link>
  )
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:hidden">
      {tab('/', 'Home', House, path === '/')}
      {tab(pending ? '/tasks/review' : '/tasks', 'Tasks', ListChecks, path.startsWith('/tasks'), pending)}
      {member ? tab('/team', 'Progress', ChartColumn, isOn(path, '/team')) : tab('/people', 'People', Users, isOn(path, '/people'))}
      {tab('/brain', 'Brain', Brain, isOn(path, '/brain'))}
      {tab('/more', 'More', Menu, more)}
    </nav>
  )
}

function QuickAdd({ role, calling, onTask, onClose }: { role: Role; calling: boolean; onTask: () => void; onClose: () => void }) {
  const items: [string, string, LucideIcon, string][] = [
    ['/updates', 'Daily update', ClipboardPen, 'Done, left, blocked, tomorrow'],
    ...(role === 'admin' ? [] : [['/schedule?book=1', 'Book call with Abhigyan', CalendarClock, '30 minutes, pick a free slot'] as [string, string, LucideIcon, string]]),
    ['/brain/new', 'Brain page', FilePlus2, 'SOP, script, FAQ, notes'],
    ...(calling ? [['/call', 'Call queue', Phone, 'Next lead to call'] as [string, string, LucideIcon, string]] : []),
  ]
  return (
    <Sheet title="Quick add" onClose={onClose}>
      <ul className="space-y-2">
        <li><button data-focus onClick={onTask} className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-line px-4 text-left hover:bg-tint/60"><ListChecks size={22} className="text-blue-text" /><span><span className="block font-semibold">New task</span><span className="block text-sm text-muted">{role === 'admin' ? 'Live at once' : 'For yourself, or for others via Admin review'}</span></span></button></li>
        {items.map(([href, label, Icon, sub]) => <li key={href}><Link href={href} onClick={onClose} className="flex min-h-16 items-center gap-3 rounded-xl border border-line px-4 hover:bg-tint/60"><Icon size={22} className="text-blue-text" /><span><span className="block font-semibold">{label}</span><span className="block text-sm text-muted">{sub}</span></span></Link></li>)}
      </ul>
    </Sheet>
  )
}

export function ThemeButton({ wide = false }: { wide?: boolean }) {
  const flip = () => {
    const dark = !document.documentElement.classList.contains('dark')
    document.documentElement.classList.toggle('dark', dark)
    void setTheme(dark ? 'dark' : 'light')
  }
  return (
    <button type="button" onClick={flip} aria-label="Switch dark mode" title="Switch dark mode" className={wide ? button('secondary', 'sm') : 'flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-tint'}>
      <Moon size={20} strokeWidth={1.8} className="dark:hidden" /><Sun size={20} strokeWidth={1.8} className="hidden dark:block" />
      {wide && <><span className="dark:hidden">Turn on dark mode</span><span className="hidden dark:inline">Turn off dark mode</span></>}
    </button>
  )
}

function Palette({ people, role, calling, areas, onClose }: { people: Person[]; role: Role; calling: boolean; areas: Areas; onClose: () => void }) {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const found = useMemo(() => {
    const s = q.trim().toLowerCase()
    const has = (...t: string[]) => t.some((x) => x.toLowerCase().includes(s))
    return [
      ...(role === 'caller' ? [] : people).filter((p) => has(p.full_name, p.email ?? '')).slice(0, 8).map((p) => ({ href: `/team/${p.id}`, label: p.full_name, icon: <Avatar name={p.full_name} size={32} />, tail: <RolePill role={p.role} /> })),
      ...NAV.filter((n) => allowed(n, role, calling, areas) && has(n.label)).map((n) => ({ href: n.href, label: n.label, icon: <span className="flex size-8 items-center justify-center text-muted"><n.icon size={20} strokeWidth={1.8} /></span>, tail: null })),
    ]
  }, [q, people])
  const open = (href: string) => { onClose(); router.push(href) }
  return (
    <Sheet title="Search" onClose={onClose}>
      <input data-focus value={q} aria-label="Search" placeholder={role === 'caller' ? 'Screen name' : 'Name, email or screen'}
        onChange={(e) => { setQ(e.target.value); setAt(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const next = Math.max(0, Math.min(found.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
            setAt(next)
            list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
          }
          if (e.key === 'Enter' && found[at]) open(found[at].href)
        }}
        className="h-12 w-full rounded-[10px] border border-line bg-surface px-3.5 text-base" />
      <ul ref={list} className="mt-3 max-h-[50dvh] overflow-y-auto">
        {found.map((f, i) => (
          <li key={f.href}><button onClick={() => open(f.href)} onMouseMove={() => setAt(i)} className={`flex h-13 w-full items-center gap-3 rounded-[10px] px-2 text-left font-medium ${i === at ? 'bg-tint' : ''}`}>{f.icon}<span className="min-w-0 flex-1 truncate">{f.label}</span>{f.tail}</button></li>
        ))}
        {!found.length && <li className="py-6 text-center text-sm text-muted">Nothing matches "{q}". Try a shorter word.</li>}
      </ul>
    </Sheet>
  )
}
