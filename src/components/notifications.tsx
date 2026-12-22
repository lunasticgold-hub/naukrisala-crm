'use client'

import { Bell, CheckCheck, ClipboardCheck, Contact, ListChecks, Sun, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { markRead } from '@/lib/lead-actions'
import { ago } from '@/lib/leads'
import { button, Empty, PageHead } from './ui'

type N = { id: number; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }
const ICON: Record<string, typeof Bell> = { review: ClipboardCheck, review_result: ClipboardCheck, task: ListChecks, proof: ListChecks, blocked: TriangleAlert, escalation: TriangleAlert, lead: Contact, digest: Sun }

export function Notifications({ items }: { items: N[] }) {
  const router = useRouter(); const [busy, go] = useTransition()
  const unread = items.filter((n) => !n.read_at).length
  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title="Notifications" sub={unread ? `${unread} new` : 'You are all caught up'}>
        {unread > 0 && <button disabled={busy} onClick={() => go(async () => { await markRead(); router.refresh() })} className={button('secondary', 'sm')}><CheckCheck size={18} /> Mark all read</button>}
      </PageHead>
      {!items.length ? <Empty icon={<Bell size={24} />} title="Nothing yet" text="New tasks, approvals, website leads and your morning summary show up here." /> : (
        <ul className="card divide-y divide-line">{items.map((n) => {
          const Icon = ICON[n.kind] ?? Bell
          return (
            <li key={n.id}>
              <Link href={n.link ?? '/notifications'} onClick={() => { if (!n.read_at) void markRead([n.id]) }} className={`flex gap-3 p-4 hover:bg-tint/60 ${n.read_at ? '' : 'bg-tint/40'}`}>
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${n.kind === 'review' ? 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-200' : 'bg-tint text-blue-text'}`}><Icon size={20} /></span>
                <span className="min-w-0 flex-1"><span className={`block ${n.read_at ? '' : 'font-semibold'}`}>{n.title}</span>{n.body && <span className="block break-words text-sm text-muted">{n.body}</span>}<span className="text-xs text-muted">{ago(n.created_at)}</span></span>
                {!n.read_at && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-blue" aria-label="New" />}
              </Link>
            </li>
          )
        })}</ul>
      )}
    </div>
  )
}
