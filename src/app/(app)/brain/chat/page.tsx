import { BrainChat } from '@/components/brain-chat'
import { getMe } from '@/lib/session'

export const metadata = { title: 'Ask Brain' }
const uuid = (v?: string) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : undefined)
export default async function Page({ searchParams }: { searchParams: Promise<{ chat?: string; task?: string; lead?: string; label?: string; q?: string }> }) {
  await getMe()
  const p = await searchParams
  return <BrainChat key={[p.chat, p.task, p.lead, p.q].join()} variant="page" chatId={uuid(p.chat)} firstQ={p.chat ? undefined : p.q?.slice(0, 2000)} focus={{ task: uuid(p.task), lead: uuid(p.lead), label: p.label?.slice(0, 160) }} />
}
