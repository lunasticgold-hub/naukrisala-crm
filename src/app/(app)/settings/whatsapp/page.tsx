import { Back } from '@/components/back'
import { WhatsAppSettings } from '@/components/whatsapp-settings'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'WhatsApp' }
export const dynamic = 'force-dynamic'
export default async function Page() {
  const me = await requireAdmin()
  const c = await db()
  const [{ data: s }, { data: st }, { data: du }, { data: log }, { data: self }] = await Promise.all([
    c.from('app_settings').select('value').eq('key', 'whatsapp').maybeSingle(),
    c.from('app_settings').select('value').eq('key', 'whatsapp_status').maybeSingle(),
    c.from('app_settings').select('value').eq('key', 'daily_update').maybeSingle(),
    c.from('whatsapp_messages').select('id, event_type, recipient_name, number, body, status, error, attempts, created_at, sent_at, next_try_at').order('id', { ascending: false }).limit(200),
    c.from('users').select('whatsapp_number').eq('id', me.id).single(),
  ])
  const { data: wa } = await c.from('worker_state').select('heartbeat_at, wa_status, wa_qr, wa_pairing_code, wa_number, wa_error, wa_desired, info').eq('id', 1).maybeSingle()
  const project = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').match(/https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1] ?? ''
  return <><Back /><PageHead title="WhatsApp notifications" sub="Work alerts on WhatsApp, always together with the in-app notification. Only work summaries and a CRM link are sent. Free with your own linked WhatsApp." />
    <WhatsAppSettings s={(s?.value ?? {}) as never} status={(st?.value ?? {}) as never} daily={(du?.value ?? {}) as never} log={(log ?? []) as never} myNumber={self?.whatsapp_number ?? null} myId={me.id} project={project} wa={wa as never} /></>
}
