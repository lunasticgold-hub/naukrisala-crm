import { Back } from '@/components/back'
import { NoteTakerSettings } from '@/components/note-taker-settings'
import { PageHead } from '@/components/ui'
import { googleReady } from '@/lib/google'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { NoteTaker } from '@/lib/meetings'

export const metadata = { title: 'Note taker' }
export const dynamic = 'force-dynamic'
export default async function Page({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  await requireAdmin()
  const c = await db()
  const [{ data }, { data: g }, { data: st }, { data: del }] = await Promise.all([
    c.from('app_settings').select('value').eq('key', 'note_taker').maybeSingle(),
    c.rpc('google_status'),
    c.from('worker_state').select('heartbeat_at, info').eq('id', 1).maybeSingle(),
    c.from('audit_log').select('id, action, entity_name, changes, created_at').in('action', ['recording_auto_deleted', 'recording_deleted', 'note_taker_removed_discarded']).order('id', { ascending: false }).limit(20),
  ])
  return <><Back /><PageHead title="Note taker" sub="NaukriSala Notes: record or upload a meeting, get a transcript, notes and proposed tasks. Free, on your own server. Tasks always wait for your review." />
    <NoteTakerSettings s={(data?.value ?? {}) as NoteTaker} google={g as never} googleReady={googleReady()} server={st as never} deletions={(del ?? []) as never} msg={(await searchParams).google ?? ''} /></>
}
