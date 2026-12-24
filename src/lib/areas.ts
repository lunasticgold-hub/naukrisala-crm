import 'server-only'
import { cache } from 'react'
import { db } from './supabase'

/** Workspaces this person can open, with the number of things waiting for them. The database decides. */
export const getAreas = cache(async (): Promise<Record<string, number>> => {
  const c = await db()
  const list = await Promise.all((['content', 'job_alerts'] as const).map(async (a) => [a, (await c.rpc(`${a}_me`)).data as { todo?: number } | null] as const))
  return Object.fromEntries(list.flatMap(([a, d]) => (d ? [[a, d.todo ?? 0]] : [])))
})
