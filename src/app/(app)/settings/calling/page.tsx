import { Back } from '@/components/back'
import { CallingSettings } from '@/components/calling-settings'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Template } from '@/lib/leads'

export const metadata = { title: 'Calling setup' }
export default async function Page() {
  await requireAdmin()
  const c = await db()
  const [{ data: t }, { data: s }] = await Promise.all([c.from('templates').select('key, name, body').order('sort').returns<Template[]>(), c.from('app_settings').select('key, value').in('key', ['caller_script', 'auto_assign', 'retry_rules'])])
  const v = Object.fromEntries((s ?? []).map((x) => [x.key, x.value]))
  return <><Back /><PageHead title="Calling setup" sub="Lead assignment, WhatsApp messages and the caller script." /><CallingSettings templates={t ?? []} script={String(v.caller_script ?? '')} autoAssign={Boolean(v.auto_assign)} rules={v.retry_rules ?? {}} /></>
}
