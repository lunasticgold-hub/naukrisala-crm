import { WaInbox } from '@/components/wa-inbox'
import { PageHead } from '@/components/ui'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { WaThread } from '@/lib/wa-actions'

export const metadata = { title: 'WhatsApp' }
export default async function Page({ searchParams }: { searchParams: Promise<{ chat?: string }> }) {
  const me = await getMe(); const { chat } = await searchParams
  const c = await db()
  const [{ data: list }, { data: s }, { data: people }] = await Promise.all([c.rpc('wa_threads'), c.rpc('wa_inbox_state'), c.rpc('team_directory')])
  return <><PageHead title="WhatsApp" sub="Messages from leads. Every new number is added to Leads with the source WhatsApp." />
    <WaInbox key={chat ?? ''} first={(list ?? []) as WaThread[]} connected={Boolean((s as { connected?: boolean } | null)?.connected)} admin={me.role === 'admin'} start={/^\d{8,15}$/.test(chat ?? '') ? '+' + chat : null}
      people={Object.fromEntries(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]))} /></>
}
