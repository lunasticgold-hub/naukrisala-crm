import { AuthCard } from '@/components/auth-card'

export default function Page() {
  return <AuthCard title="Connect the database"><p>This app is not connected to Supabase yet. Add the environment variables listed in the README in Vercel, then redeploy.</p></AuthCard>
}
