import { notFound } from 'next/navigation'
import { ContentPage } from '@/components/content-page'
import type { Maker } from '@/components/content-assign'
import type { CComment, CEvent, Check, Item, Media, Version } from '@/lib/content'
import { contentBase } from '@/lib/content-data'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Content' }
export const dynamic = 'force-dynamic'
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string; tab?: string }> }) {
  const { id } = await params; if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const b = await contentBase(); if (!b) notFound()
  const c = await db(); const boss = b.me.crole !== 'creator'
  const { data: item } = await c.from('content_items').select('*').eq('id', id).maybeSingle<Item>()
  if (!item) notFound() // also for people who may not see it: the page does not say that it exists
  const [{ data: versions }, { data: media }, { data: comments }, { data: checks }, { data: events }, { data: draft }, { data: makers }, { data: courses }, { data: others }] = await Promise.all([
    c.from('content_versions').select('*').eq('item_id', id).order('n').returns<Version[]>(), c.from('content_media').select('*').eq('item_id', id).order('pos').returns<Media[]>(),
    c.from('content_comments').select('*').eq('item_id', id).order('created_at').returns<CComment[]>(), c.from('content_checks').select('*').eq('item_id', id).returns<Check[]>(), c.from('content_events').select('*').eq('item_id', id).order('id').returns<CEvent[]>(),
    c.from('content_drafts').select('fields, rev').eq('item_id', id).maybeSingle(), boss ? c.rpc('content_makers') : Promise.resolve({ data: [] }), boss ? c.from('courses').select('name').order('sort') : Promise.resolve({ data: [] }),
    c.from('content_items').select('id, title, hook, status, created_at, visual').neq('status', 'cancelled').order('created_at', { ascending: false }).limit(1000),
  ])
  const ready = (media ?? []).filter((m) => m.status === 'ready')
  const { data: links } = ready.length ? await c.storage.from('content').createSignedUrls(ready.map((m) => m.path), 7200) : { data: [] }
  const urls = Object.fromEntries((links ?? []).flatMap((l, i) => (l.signedUrl ? [[ready[i].id, l.signedUrl]] : [])))
  const q = await searchParams; const v = Number(q.v); const tab = (['brief', 'submission', 'feedback', 'history'] as const).find((t) => t === q.tab) ?? null
  return <ContentPage key={id} item={item} me={b.me} names={b.names} roles={b.roles} versions={versions ?? []} media={media ?? []} urls={urls} comments={comments ?? []} checks={checks ?? []} events={events ?? []} draft={draft} makers={(makers ?? []) as Maker[]}
    courses={(courses ?? []).map((x) => x.name as string).filter((x) => x !== 'Not sure yet')} others={(others ?? []) as never} visuals={[...new Set((others ?? []).map((o) => o.visual as string).filter(Boolean))]} v={versions?.some((x) => x.n === v) ? v : null} tab={tab} />
}
