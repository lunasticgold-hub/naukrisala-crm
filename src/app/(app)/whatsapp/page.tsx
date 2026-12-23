import { WaInbox } from '@/components/wa-inbox'
import { Empty, PageHead } from '@/components/ui'
import { MessageCircle } from 'lucide-react'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { WaRow } from '@/lib/wa-actions'

export const metadata = { title: 'WhatsApp chats' }
export default async function Page({ searchParams }: { searchParams: Promise<{ chat?: string }> }) {
  const me = await getMe(); const { chat } = await searchParams
  const c = await db()
  const [{ data: list }, { data: s }, { data: courses }] = await Promise.all([c.rpc('wa_list'), c.rpc('wa_state'), c.from('courses').select('name').order('sort')])
  const st = s as { use: boolean; paste: boolean; connected: boolean; last_event: string | null } | null
  if (!st?.use) return <Empty icon={<MessageCircle size={28} />} title="WhatsApp chats are for the Calling team" text="Chats sent to your department will appear here." action={{ href: '/', label: 'Go to Home' }} />
  return <><PageHead title="WhatsApp chats" sub="Who wrote, what they want, and which lead they are. Replies are always sent by a person in WhatsApp." />
    <WaInbox first={(list ?? []) as WaRow[]} state={st} start={/^[0-9a-f-]{36}$/.test(chat ?? '') ? chat! : null} me={{ id: me.id, name: me.full_name, role: me.role }} courses={(courses ?? []).map((x) => x.name)} /></>
}
