import { Back } from '@/components/back'
import { NoteTakerSettings } from '@/components/note-taker-settings'
import { PageHead } from '@/components/ui'
import { apiKey } from '@/lib/brain-ai'
import { googleReady } from '@/lib/google'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import { NoteBotSettings } from '@/components/note-bot-settings'
import type { BotState } from '@/lib/note-bot'
import type { NoteTaker } from '@/lib/meetings'

export const metadata = { title: 'Note taker' }
export const dynamic = 'force-dynamic'
export default async function Page({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  await requireAdmin()
  const c = await db()
  const [{ data }, { data: g }, { data: stored }, { data: ready }, { data: del }, { data: bot }] = await Promise.all([
    c.from('app_settings').select('value').eq('key', 'note_taker').maybeSingle(),
    c.rpc('google_status'),
    c.rpc('recordings_stored'), c.rpc('notes_ready'),
    c.from('audit_log').select('id, action, entity_name, changes, created_at').in('action', ['recording_auto_deleted', 'recording_deleted', 'note_taker_removed_discarded']).order('id', { ascending: false }).limit(20),
    c.rpc('note_bot_state'),
  ])
  return <><Back /><PageHead title="Note taker" sub="It joins your Google Meets, listens and writes notes. Nothing is recorded. Free. Tasks always wait for your review." />
    <div className="mb-4"><NoteBotSettings bot={(bot ?? { on: false, online: false }) as BotState} google={Boolean(g)} /></div>
    <NoteTakerSettings s={(data?.value ?? {}) as NoteTaker} google={g as never} googleReady={googleReady()} stored={Number(stored ?? 0)} ready={ready === true && Boolean(apiKey('groq'))} deletions={(del ?? []) as never} msg={(await searchParams).google ?? ''} /></>
}
