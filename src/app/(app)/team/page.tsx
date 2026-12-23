import { redirect } from 'next/navigation'

// The team section is now People (org chart, directory, progress for everyone).
export default async function Page({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const { range } = await searchParams
  redirect(`/people?tab=progress${range === 'week' ? '&range=week' : ''}`)
}
