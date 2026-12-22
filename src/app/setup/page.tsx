import { redirect } from 'next/navigation'
import { AuthCard } from '@/components/auth-card'
import { SetupForm } from '@/components/auth-forms'
import { serviceDb } from '@/lib/supabase'

export const metadata = { title: 'First setup' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  const { count, error } = await serviceDb().from('users').select('id', { count: 'exact', head: true }).eq('role', 'admin')
  if (error) return <AuthCard title="Database not ready"><p>Run the file <b>0001_users_hierarchy.sql</b> in the Supabase SQL Editor, then reload this page.</p></AuthCard>
  if (count) redirect('/login')
  return <AuthCard title="Create the first Admin"><SetupForm /></AuthCard>
}
