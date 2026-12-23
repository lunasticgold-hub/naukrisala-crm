import { BrainEditor } from '@/components/brain-view'
import { brainSections } from '@/lib/brain-data'
import { getMe } from '@/lib/session'

export const metadata = { title: 'New Brain page' }
export default async function Page({ searchParams }: { searchParams: Promise<{ section?: string; title?: string; question?: string }> }) {
  const me = await getMe()
  const { section, title, question } = await searchParams
  const { sections, canPublishIn } = await brainSections(me)
  return <BrainEditor page={null} sections={sections} start={{ section: sections.some((s) => s.id === section) ? section : undefined, title }} canPublishIn={canPublishIn} isAdmin={me.role === 'admin'}
    question={question && /^[0-9a-f-]{36}$/.test(question) ? question : undefined} />
}
