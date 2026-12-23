import { BrainHome } from '@/components/brain-view'
import { brainSections } from '@/lib/brain-data'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { BrainHit } from '@/lib/workspace'

export const metadata = { title: 'Brain' }
export default async function Page({ searchParams }: { searchParams: Promise<{ section?: string; q?: string; tab?: string }> }) {
  const me = await getMe()
  const { section, q } = await searchParams
  const c = await db()
  const { sections, canPublishIn } = await brainSections(me)
  const sec = sections.some((s) => s.id === section) ? section : undefined
  const [{ data: all }, { data: recent }, { data: props }, questions] = await Promise.all([
    c.from('brain_pages').select('id,title,section,page_type,status,tags,pinned,updated_at,start_here').neq('status', 'archived').order('updated_at', { ascending: false }).limit(1000),
    c.rpc('brain_search', { p_q: '', p_section: sec ?? null, p_limit: sec ? 50 : 12 }),
    c.from('brain_versions').select('page_id').eq('status', 'proposed'),
    me.role !== 'caller' ? c.from('brain_questions').select('id,question,asked_by_name,status,created_at').eq('status', 'no_answer').order('created_at', { ascending: false }).limit(100) : Promise.resolve({ data: null }),
  ])
  type P = BrainHit & { start_here: string[] }
  const pages = ((all ?? []) as P[]).map((p) => ({ ...p, snippet: '', rank: 0 }))
  const counts = pages.reduce<Record<string, number>>((m, p) => ((m[p.section] = (m[p.section] ?? 0) + 1), m), {})
  const paths = [{ path: 'everyone', label: 'Everyone' }, ...sections.filter((s) => !['company', 'decisions', 'meetings', 'finance'].includes(s.id)).map((s) => ({ path: s.id, label: `New in ${s.short}` }))]
  const titles = Object.fromEntries(pages.map((p) => [p.id, p]))
  const drafts = [
    ...pages.filter((p) => p.status === 'draft' && canPublishIn.includes(p.section)).map((p) => ({ id: p.id, title: p.title, kind: 'draft' })),
    ...[...new Set((props ?? []).map((v) => v.page_id))].filter((id) => titles[id] && canPublishIn.includes(titles[id].section)).map((id) => ({ id, title: titles[id].title, kind: 'suggestion' })),
  ]
  return <BrainHome sections={sections.map((s) => ({ ...s, count: counts[s.id] ?? 0 }))} section={sec} initialQ={q}
    pinned={pages.filter((p) => p.pinned && p.status === 'published' && (!sec || p.section === sec))} recent={(recent ?? []) as BrainHit[]}
    startHere={paths.map((p) => ({ ...p, pages: pages.filter((x) => x.status === 'published' && x.start_here?.includes(p.path)) }))}
    drafts={sec ? drafts.filter((d) => titles[d.id]?.section === sec) : drafts} questions={(questions.data ?? null) as never} canQuestions={me.role !== 'caller'} canSearch={me.role === 'admin'} />
}
