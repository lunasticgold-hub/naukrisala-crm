import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import { PageHead } from '@/components/ui'
import { WaSetup } from '@/components/wa-setup'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Conn } from '@/lib/wa-connect'
import { waSetup } from '@/lib/wa-connect-actions'

export const metadata = { title: 'Connect WhatsApp' }
export const dynamic = 'force-dynamic'
export const maxDuration = 60
export default async function Page() {
  await requireAdmin()
  const [{ data: conn }, setup] = await Promise.all([(await db()).rpc('wa_connection'), waSetup()])
  const project = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').match(/https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1] ?? ''
  return <><Link href="/whatsapp" className="-ml-2 mb-1 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text"><ChevronLeft size={18} /> WhatsApp chats</Link>
    <PageHead title="WhatsApp connection" sub="Official connection by Meta. The CRM only reads new chats. It cannot send a message." />
    <WaSetup conn={conn as Conn} setup={setup} project={project} /></>
}
