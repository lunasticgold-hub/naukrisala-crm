import { Back } from '@/components/back'
import { NoteTakerSettings } from '@/components/note-taker-settings'
import { PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { NoteTaker } from '@/lib/meetings'

export const metadata = { title: 'Note taker' }
export default async function Page() {
  await requireAdmin()
  const { data } = await (await db()).from('app_settings').select('value').eq('key', 'note_taker').maybeSingle()
  return <><Back /><PageHead title="Note taker" sub="NaukriSala Notes joins meetings, writes notes and proposes tasks. Its tasks always wait for your review." /><NoteTakerSettings s={(data?.value ?? {}) as NoteTaker} /></>
}
