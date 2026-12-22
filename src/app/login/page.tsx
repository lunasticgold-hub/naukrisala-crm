import { redirect } from 'next/navigation'
import { AuthCard } from '@/components/auth-card'
import { LoginForm } from '@/components/auth-forms'
import { hasServiceKey, serviceDb } from '@/lib/supabase'

export const metadata = { title: 'Log in' }
const NOTE: Record<string, string> = {
  idle: 'You were logged out because the app was not used for a while.',
  inactive: 'Your login is switched off. Please speak to your Admin.',
  link: 'That reset link has expired or was already used. Ask for a new one.',
}

export default async function Page({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  if (!hasServiceKey()) return <AuthCard title="One setting missing"><p>Add <b>SUPABASE_SERVICE_ROLE_KEY</b> and <b>SETUP_CODE</b> in Vercel (Settings, Environment Variables), then redeploy.</p></AuthCard>
  const { count, error } = await serviceDb().from('users').select('id', { count: 'exact', head: true }).eq('role', 'admin')
  if (!error && count === 0) redirect('/setup')
  const { reason } = await searchParams
  return <AuthCard title="Log in" note={reason && NOTE[reason]}><LoginForm /></AuthCard>
}
