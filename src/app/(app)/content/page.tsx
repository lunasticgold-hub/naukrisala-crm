import { redirect } from 'next/navigation'
import { ContentView } from '@/components/content-view'
import type { Maker } from '@/components/content-assign'
import type { CRole, Item } from '@/lib/content'
import { contentBase } from '@/lib/content-data'
import { allRows } from '@/lib/rows'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Content Studio' }
export const dynamic = 'force-dynamic'
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const b = await contentBase(); if (!b) redirect('/')
  const c = await db(); const boss = b.me.crole !== 'creator'
  const [items, { data: makers }, { data: courses }, { data: storage }, { tab }] = await Promise.all([
    allRows<Item>((a, z) => c.from('content_items').select('*').order('created_at', { ascending: false }).order('id').range(a, z)),
    boss ? c.rpc('content_makers') : Promise.resolve({ data: [] }), boss ? c.from('courses').select('name').order('sort') : Promise.resolve({ data: [] }), boss ? c.rpc('content_storage') : Promise.resolve({ data: null }), searchParams,
  ])
  return <ContentView items={items} me={b.me as { id: string; crole: CRole }} names={b.names} roles={b.roles} makers={(makers ?? []) as Maker[]} courses={(courses ?? []).map((x) => x.name as string).filter((x) => x !== 'Not sure yet')} storage={storage as never} tab={tab === 'calendar' || tab === 'library' ? tab : 'work'} />
}
