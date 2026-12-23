import { notFound } from 'next/navigation'
import { BrainPageView } from '@/components/brain-view'
import { brainSections } from '@/lib/brain-data'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { BrainHit, BrainPage } from '@/lib/workspace'

export const metadata = { title: 'Brain page' }
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const me = await getMe()
  const c = await db()
  const { data: page } = await c.from('brain_pages').select('*').eq('id', id).maybeSingle<BrainPage>()
  if (!page) notFound()
  const [{ sections, canPublishIn }, { data: versions }, { data: tasks }, { data: related }, { data: people }] = await Promise.all([
    brainSections(me), c.from('brain_versions').select('*').eq('page_id', id).order('id', { ascending: false }).limit(100),
    c.from('tasks').select('id,title,status').eq('brain_page_id', id).limit(20),
    c.rpc('brain_search', { p_q: page.tags.slice(0, 3).join(' ') || page.title.split(' ').slice(0, 2).join(' '), p_section: null, p_limit: 6, p_published_only: true }),
    c.rpc('team_directory'),
  ])
  const name = Object.fromEntries(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]))
  return <BrainPageView page={page} section={sections.find((s) => s.id === page.section)} owner={page.owner_id ? name[page.owner_id] ?? null : null} editorName={page.updated_by ? name[page.updated_by] ?? null : null}
    versions={(versions ?? []) as never} tasks={tasks ?? []} related={((related ?? []) as BrainHit[]).filter((r) => r.id !== id).slice(0, 5)}
    canPublish={canPublishIn.includes(page.section)} canEdit canDelete={me.role === 'admin'} startTab={(await searchParams).tab === 'history' ? 'history' : 'page'} />
}
