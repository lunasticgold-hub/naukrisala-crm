'use server'

import { getMe } from './session'
import { db } from './supabase'

export type WaMsg = { id: number; direction: 'in' | 'out'; kind: string; body: string; sender_name: string | null; status: string; error: string | null; done: boolean; created_at: string }
export type WaThread = { mobile: string; lead_id: string | null; name: string; course: string | null; owner_id: string | null; last_body: string; last_direction: 'in' | 'out'; last_at: string; waiting: boolean; last_in: string | null }
const say = (e: { code?: string; message: string }) => ({ ok: false as const, message: e.code === 'P0001' || e.code === '42501' ? e.message : 'Could not save. Check your internet and try again.' })

export async function waThreads(): Promise<WaThread[]> {
  await getMe()
  return ((await (await db()).rpc('wa_threads')).data ?? []) as WaThread[]
}
export async function waThread(mobile: string): Promise<{ msgs: WaMsg[]; connected: boolean }> {
  await getMe()
  const c = await db()
  const [{ data }, { data: s }] = await Promise.all([
    c.from('wa_chats').select('id, direction, kind, body, sender_name, status, error, done, created_at').eq('mobile', mobile).order('id', { ascending: false }).limit(200), c.rpc('wa_inbox_state')])
  return { msgs: ((data ?? []) as WaMsg[]).reverse(), connected: Boolean((s as { connected?: boolean } | null)?.connected) }
}
export async function waReply(mobile: string, text: string) {
  await getMe()
  const { error } = await (await db()).rpc('wa_reply', { p_mobile: mobile, p_text: text })
  return error ? say(error) : { ok: true as const, message: 'Reply sent to WhatsApp.' }
}
export async function waDone(mobile: string) {
  await getMe()
  const { error } = await (await db()).rpc('wa_done', { p_mobile: mobile })
  return error ? say(error) : { ok: true as const, message: 'Marked as done.' }
}
