import Link from 'next/link'
import { AuthCard } from '@/components/auth-card'
import { SignupForm } from '@/components/auth-forms'
import { button } from '@/components/ui'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Create account' }
export const dynamic = 'force-dynamic'
export default async function Page() {
  const { data: open } = await (await db()).rpc('signup_open')
  if (!open) return <AuthCard title="New accounts are closed"><p className="mb-5">Please ask the NaukriSala Admin to add you.</p><Link href="/login" className={button('secondary') + ' w-full'}>Back to login</Link></AuthCard>
  return <AuthCard title="Create account"><SignupForm /></AuthCard>
}
