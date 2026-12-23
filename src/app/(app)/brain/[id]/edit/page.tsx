import { notFound } from 'next/navigation'
import { BrainEditor } from '@/components/brain-view'
import { brainSections } from '@/lib/brain-data'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { BrainPage } from '@/lib/workspace'

export const metadata = { title: 'Edit Brain page' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const me = await getMe()
  const { data: page } = await (await db()).from('brain_pages').select('*').eq('id', id).maybeSingle<BrainPage>()
  if (!page) notFound()
  const { sections, canPublishIn } = await brainSections(me)
  return <BrainEditor page={page} sections={sections} start={{}} canPublishIn={canPublishIn} isAdmin={me.role === 'admin'} />
}
