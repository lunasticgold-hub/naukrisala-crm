import { redirect } from 'next/navigation'
import { AuthCard } from '@/components/auth-card'
import { LoginForm } from '@/components/auth-forms'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Log in' }
const NOTE: Record<string, string> = {
  idle: 'You were logged out because the app was not used for a while.',
  inactive: 'Your login is switched off. Please speak to your Admin.',
  link: 'That reset link has expired or was already used. Ask for a new one.',
}

export default async function Page({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { data: needed, error } = await (await db()).rpc('setup_needed')
  if (!error && needed) redirect('/setup')
  const [{ reason }, { data: open }] = await Promise.all([searchParams, (await db()).rpc('signup_open')])
  return <AuthCard title="Log in" note={reason && NOTE[reason]}><LoginForm signup={Boolean(open)} /></AuthCard>
}
