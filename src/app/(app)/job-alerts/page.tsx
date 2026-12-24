import { notFound } from 'next/navigation'
import { JobAlerts } from '@/components/job-alerts'
import { linkJobAlerts, missingSetup } from '@/lib/job-alerts-server'
import { getMe } from '@/lib/session'

export const metadata = { title: 'Job Alerts' }
export const dynamic = 'force-dynamic'
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = await getMe(); if (!me.can_send_job_alerts) notFound() // also for a direct link: the page does not say that it exists
  await linkJobAlerts(me.role)
  const { tab } = await searchParams
  return <JobAlerts admin={me.role === 'admin'} missing={me.role === 'admin' ? missingSetup() : missingSetup().map(() => '')} start={tab === 'subscribers' || tab === 'history' ? tab : 'today'} />
}
