import { redirect } from 'next/navigation'
import { AuthCard } from '@/components/auth-card'
import { SetupForm } from '@/components/auth-forms'
import { db } from '@/lib/supabase'

export const metadata = { title: 'First setup' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  const { data: needed, error } = await (await db()).rpc('setup_needed')
  if (error) return <AuthCard title="Database not ready"><p>Run the database files in supabase/migrations in the Supabase SQL Editor, then reload this page.</p></AuthCard>
  if (!needed) redirect('/login')
  return <AuthCard title="Create the first Admin"><SetupForm /></AuthCard>
}
