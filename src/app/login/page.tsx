import { redirect } from 'next/navigation'
import { AuthCard } from '@/components/auth-card'
import { LoginForm } from '@/components/auth-forms'
import { serviceDb } from '@/lib/supabase'

export const metadata = { title: 'Log in' }
const NOTE: Record<string, string> = {
  idle: 'You were logged out because the app was not used for a while.',
  inactive: 'Your login is switched off. Please speak to your Admin.',
  link: 'That reset link has expired or was already used. Ask for a new one.',
}

export default async function Page({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { count, error } = await serviceDb().from('users').select('id', { count: 'exact', head: true }).eq('role', 'admin')
  if (!error && count === 0) redirect('/setup')
  const { reason } = await searchParams
  return <AuthCard title="Log in" note={reason && NOTE[reason]}><LoginForm /></AuthCard>
}
