import { DailyUpdates } from '@/components/daily-updates'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Daily update' }
export const dynamic = 'force-dynamic'
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10)

export default async function Page({ searchParams }: { searchParams: Promise<{ person?: string; day?: string }> }) {
  const me = await getMe()
  const { person, day } = await searchParams
  const c = await db()
  let feed = c.from('daily_updates').select('*').order('day', { ascending: false }).order('submitted_at', { ascending: false }).limit(200)
  if (person && /^[0-9a-f-]{36}$/.test(person)) feed = feed.eq('user_id', person)
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) feed = feed.eq('day', day)
  const [{ data: updates }, { data: stats }, { data: people }, { data: setting }, { data: wa }] = await Promise.all([
    feed, c.rpc('my_day_stats'),
    c.from('users').select('id, full_name, role, is_active, removed_at').order('full_name'),
    c.from('app_settings').select('value').eq('key', 'daily_update').maybeSingle(),
    me.role === 'admin' ? Promise.resolve({ data: null }) : c.from('app_settings').select('value').eq('key', 'whatsapp_status').maybeSingle(),
  ])
  const { data: adminWa } = me.role === 'admin' ? { data: null } : await c.rpc('admin_whatsapp')
  const [{ data: kpis }, { data: calling }, { data: ud }] = await Promise.all([c.rpc('department_kpis', { p_dept: null, p_user: me.id }), c.rpc('in_calling_me'), c.from('user_departments').select('department_id').eq('user_id', me.id)])
  const callingDept = me.role !== 'admin' && Boolean(calling) && ((ud ?? []).some((d) => d.department_id === 'calling') || !(ud ?? []).length)
  const mine = (updates ?? []).find((u) => u.user_id === me.id && u.day === today()) ?? null
  return <DailyUpdates me={{ id: me.id, role: me.role, name: me.full_name }} updates={updates ?? []} stats={(stats ?? {}) as Record<string, number>} mine={mine}
    people={(people ?? []).filter((p) => !p.removed_at)} due={String((setting?.value as { due?: string })?.due ?? '20:30')} today={today()} filter={{ person: person ?? '', day: day ?? '' }}
    waConnected={Boolean((wa?.value as { connected?: boolean } | null)?.connected)} adminWa={(adminWa as string | null) ?? null}
    kpis={((kpis ?? []) as { id: number; name: string; unit: string; source: string; department_id: string }[]).filter((k) => k.source === 'manual').map((k) => ({ id: k.id, name: k.name, unit: k.unit, dept: k.department_id }))} calling={callingDept} />
}
