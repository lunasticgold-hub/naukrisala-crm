import 'server-only'
import { db } from './supabase'
import { getDepts, getMyDepts } from './workspace-data'
import { SECTIONS_EXTRA } from './workspace'
import type { Member } from './types'

/** Brain sections (departments + Company, Decisions, Meeting notes) and where this person may publish. Mirrors app.can_publish_brain. */
export async function brainSections(me: Member) {
  const [depts, mine, names] = await Promise.all([getDepts(), getMyDepts(me.id), (await db()).rpc('brain_section_names')])
  const sections = [...SECTIONS_EXTRA.slice(0, 1), ...((names.data ?? []) as { id: string; name: string; short: string; colour: string }[]).map((d) => ({ id: d.id, name: d.name, short: d.short, colour: d.colour })), ...SECTIONS_EXTRA.slice(1)]
  const can = (id: string) => me.role === 'admin' || (id !== 'finance' && ((['company', 'decisions', 'meetings'].includes(id) && me.role === 'manager')
    || depts.some((d) => d.id === id && d.lead_user_id === me.id) || mine.some((m) => m.department_id === id && (m.can_publish || me.role === 'manager'))))
  return { sections: sections.filter((s) => s.id !== 'finance' || me.role === 'admin' || mine.some((m) => m.department_id === 'finance')), canPublishIn: sections.map((s) => s.id).filter(can) }
}
