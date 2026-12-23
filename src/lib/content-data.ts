import 'server-only'
import type { CRole } from './content'
import { getMe } from './session'
import { db } from './supabase'

/** Who is looking at Content Studio, and the first names used on screen. Null = no access. */
export async function contentBase() {
  const me = await getMe(); const c = await db()
  const [{ data: m }, { data: people }] = await Promise.all([c.rpc('content_me'), c.rpc('team_directory')])
  if (!m) return null
  const list = (people ?? []) as { id: string; full_name: string; role: string }[]; const of = (r: string, alt: string) => list.find((p) => p.role === r)?.full_name.split(' ')[0] ?? alt
  return { me: { id: me.id, crole: (m as { role: CRole }).role }, names: Object.fromEntries(list.map((p) => [p.id, p.full_name])) as Record<string, string>, roles: { production: of('manager', 'Manager'), final: of('admin', 'Admin') } }
}
