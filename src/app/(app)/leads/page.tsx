import { LeadsView } from '@/components/leads-view'
import { allRows } from '@/lib/rows'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Lead } from '@/lib/leads'

export const metadata = { title: 'Leads' }
export default async function Page() {
  const me = await getMe()
  const c = await db()
  const [leads, { data: people }, { data: courses }] = await Promise.all([
    allRows<Lead>((a, z) => c.from('leads').select('*').order('created_at', { ascending: false }).order('id').range(a, z)),
    c.from('users').select('id, full_name, role, is_active').order('full_name'),
    c.from('courses').select('name').order('sort'),
  ])
  return <LeadsView leads={leads} people={people ?? []} courses={(courses ?? []).map((x) => x.name)} me={{ id: me.id, role: me.role }} />
}
