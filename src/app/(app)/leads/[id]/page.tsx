import { notFound } from 'next/navigation'
import { LeadPage } from '@/components/lead-page'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Activity, Call, Lead, Task, Template } from '@/lib/leads'

export const metadata = { title: 'Lead' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound()
  const me = await getMe()
  const c = await db()
  const { data: lead } = await c.from('leads').select('*').eq('id', id).maybeSingle<Lead>()
  if (!lead) notFound()
  const [{ data: calls }, { data: tasks }, { data: acts }, { data: people }, { data: templates }, { data: script }, { data: courses }, { data: directory }, { data: wa }] = await Promise.all([
    c.from('calls').select('*').eq('lead_id', id).order('created_at', { ascending: false }).returns<Call[]>(),
    c.from('tasks').select('*').eq('lead_id', id).order('due_at', { ascending: true }).returns<Task[]>(),
    c.from('activities').select('*').eq('lead_id', id).order('id', { ascending: false }).limit(300).returns<Activity[]>(),
    c.from('users').select('id, full_name, role, is_active').order('full_name'),
    c.from('templates').select('key, name, body').order('sort').returns<Template[]>(),
    c.from('app_settings').select('value').eq('key', 'caller_script').maybeSingle(),
    c.from('courses').select('name').order('sort'),
    c.rpc('team_directory'),
    c.from('wa_conversations').select('id').eq('lead_id', id).order('last_message_at', { ascending: false }).limit(1),
  ])
  return <LeadPage chat={wa?.[0]?.id ?? null} lead={lead} calls={calls ?? []} tasks={tasks ?? []} acts={acts ?? []} people={people ?? []} templates={templates ?? []} directory={(directory ?? []) as { id: string; full_name: string; role: string }[]}
    script={String(script?.value ?? '')} courses={(courses ?? []).map((x) => x.name)} me={{ id: me.id, role: me.role, name: me.full_name }} />
}
