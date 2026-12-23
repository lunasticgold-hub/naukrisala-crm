import { CheckCircle2, Clock, Send } from 'lucide-react'
import Link from 'next/link'
import { FORMATS, OPEN, type Item } from '@/lib/content'
import { shortWhen } from '@/lib/leads'

/** Production deadlines and posting dates, always told apart by colour, icon and word. */
type Day = { i: Item; kind: 'due' | 'post' | 'live'; at: string }
export function contentDays(items: Item[]): Day[] {
  return items.flatMap((i): Day[] => (i.status === 'cancelled' ? [] : [...(OPEN.includes(i.status) ? [{ i, kind: 'due' as const, at: i.due_at }] : []), ...(i.status === 'published' && i.published_at ? [{ i, kind: 'live' as const, at: i.published_at }] : i.publish_at ? [{ i, kind: 'post' as const, at: i.publish_at }] : [])])).sort((a, b) => a.at.localeCompare(b.at))
}
export const DAY = { due: { label: 'Deadline', Icon: Clock, cls: 'bg-warn-bg text-warn' }, post: { label: 'Planned post', Icon: Send, cls: 'bg-tint text-blue-text' }, live: { label: 'Posted', Icon: CheckCircle2, cls: 'bg-ok-bg text-ok' } }
export function DayList({ days }: { days: Day[] }) {
  return <ul className="card divide-y divide-line">{days.map((d) => { const k = DAY[d.kind]; return <li key={d.i.id + d.kind}><Link href={`/content/${d.i.id}`} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5 hover:bg-tint/60"><span className={`inline-flex w-32 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${k.cls}`}><k.Icon size={14} /> {k.label}</span><span className="min-w-0 flex-1"><span className="block truncate font-medium">{d.i.title}</span><span className="block text-xs text-muted">{shortWhen(d.at)} · {FORMATS[d.i.format]}</span></span></Link></li> })}</ul>
}

