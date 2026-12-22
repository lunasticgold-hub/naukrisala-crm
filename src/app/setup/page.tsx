import { redirect } from 'next/navigation'
import { AuthCard } from '@/components/auth-card'
import { SetupForm } from '@/components/auth-forms'
import { hasServiceKey, serviceDb } from '@/lib/supabase'

export const metadata = { title: 'First setup' }
export const dynamic = 'force-dynamic'

export default async function Page() {
  if (!hasServiceKey()) return <AuthCard title="One setting missing"><p>Add <b>SUPABASE_SERVICE_ROLE_KEY</b> and <b>SETUP_CODE</b> in Vercel (Settings, Environment Variables), then redeploy.</p></AuthCard>
  const { count, error } = await serviceDb().from('users').select('id', { count: 'exact', head: true }).eq('role', 'admin')
  if (error) return <AuthCard title="Database not ready"><p>Run the file <b>0001_users_hierarchy.sql</b> in the Supabase SQL Editor, then reload this page.</p></AuthCard>
  if (count) redirect('/login')
  return <AuthCard title="Create the first Admin"><SetupForm /></AuthCard>
}
