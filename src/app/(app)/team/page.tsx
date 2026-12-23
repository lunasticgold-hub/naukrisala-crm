import { redirect } from 'next/navigation'
import { getMe } from '@/lib/session'

export default async function Page({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const me = await getMe()
  if (me.role === 'caller') redirect(`/team/${me.id}`)
  const { range } = await searchParams
  redirect(`/people?tab=progress${range === 'week' ? '&range=week' : ''}`)
}
