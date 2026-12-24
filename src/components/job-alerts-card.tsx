import { BellRing, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { istNow } from '@/lib/format'
import { db } from '@/lib/supabase'

/** Home card, only for people with the permission. Amber when people still wait after 11:00. */
export async function JobAlertsCard() {
  const { data } = await (await db()).rpc('job_alerts_me'); const d = data as { todo: number; sent: number; total: number; made: boolean; live: boolean } | null
  if (!d) return null
  const late = d.todo > 0 && istNow().hour >= 11
  return <Link href="/job-alerts" className={`card mb-5 flex min-h-16 items-center gap-3 px-4 py-3 hover:border-blue ${late ? '!border-warn !bg-warn-bg text-warn' : ''}`}><BellRing size={22} className={late ? '' : 'text-blue-text'} /><span className="min-w-0 flex-1"><b className="font-semibold">Job alerts today</b><span className={`block text-sm ${late ? '' : 'text-muted'}`}>{!d.made ? 'Queue not generated yet' : !d.total ? 'Nobody to message' : `${d.todo} pending · ${d.sent} sent`}{!d.live && ' · test mode'}</span></span><ChevronRight size={18} /></Link>
}
