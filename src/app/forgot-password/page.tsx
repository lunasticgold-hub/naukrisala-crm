import { AuthCard } from '@/components/auth-card'
import { ForgotForm } from '@/components/auth-forms'

export const metadata = { title: 'Forgot password' }
export default function Page() {
  return <AuthCard title="Forgot password"><ForgotForm /></AuthCard>
}
