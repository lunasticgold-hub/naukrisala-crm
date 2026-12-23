'use server'

import { revalidatePath } from 'next/cache'
import { SUPABASE_KEY, SUPABASE_URL } from './env'
import { getMe, requireAdmin } from './session'
import { db } from './supabase'
import type { Result } from './types'

type R = Result & { data?: unknown }
function err(e: { code?: string; message: string; hint?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined }
  console.error('db', e.code, e.message)
  return { ok: false, message: 'Could not save. Check your internet and try again.' }
}
/** Nudges the WhatsApp sender so messages go out within seconds. Never fails the user's action. */
async function wake() {
  try { await fetch(`${SUPABASE_URL}/functions/v1/wa-dispatch`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY }, body: '{}', signal: AbortSignal.timeout(1500) }) } catch { /* sender retries by itself */ }
}

export async function removalCheck(id: string) {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('admin_removal_check', { p_id: id })
  return error ? null : (data as { open_leads: number; live_tasks: number; pending_assigned: number; meetings: number; reports: number; is_self: boolean; last_admin: boolean })
}
export async function removeMember(id: string, owner: string, confirm: string): Promise<R> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('admin_remove_user', { p_id: id, p_new_owner: owner, p_confirm: confirm })
  if (error) return err(error)
  const d = data as { leads: number; tasks: number; to: string }
  revalidatePath('/', 'layout'); return { ok: true, message: `Removed. ${d.leads} leads and ${d.tasks} tasks moved to ${d.to}.` }
}
export async function setWhatsapp(id: string, number: string, optIn: boolean): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('admin_set_whatsapp', { p_id: id, p_number: number, p_opt_in: optIn })
  if (error) return err(error)
  revalidatePath('/team'); revalidatePath(`/team/${id}`); return { ok: true, message: number.trim() ? 'WhatsApp number saved.' : 'WhatsApp number removed.' }
}
export async function submitUpdate(raw: Record<string, string>): Promise<R> {
  await getMe()
  // Department numbers arrive as kpi_<id> fields (works the same from the offline queue).
  const kpis = Object.fromEntries(Object.entries(raw).filter(([k, v]) => k.startsWith('kpi_') && String(v).trim() !== '').map(([k, v]) => [k.slice(4), String(v).trim()]))
  const p = { ...Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith('kpi_'))), kpis }
  const { data, error } = await (await db()).rpc('daily_update_submit', { p })
  if (error) return err(error)
  void wake()
  revalidatePath('/updates'); revalidatePath('/', 'layout')
  return { ok: true, message: (data as { first: boolean }).first ? 'Daily update sent. Admin has been notified.' : 'Update edited.', data }
}
export async function saveUpdateSettings(p: Record<string, unknown>): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('daily_update_settings_save', { p })
  if (error) return err(error)
  revalidatePath('/settings/whatsapp'); return { ok: true, message: 'Saved.' }
}
export async function waTest(): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('wa_test')
  if (error) return err(error)
  await wake(); revalidatePath('/settings/whatsapp'); return { ok: true, message: 'Test message queued. Check the delivery log below.' }
}
export async function waRetry(id: number): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('wa_retry', { p_id: id })
  if (error) return err(error)
  await wake(); revalidatePath('/settings/whatsapp'); return { ok: true, message: 'Sending again.' }
}
export async function waSave(p: Record<string, unknown>): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('wa_settings_save', { p })
  if (error) return err(error)
  revalidatePath('/settings/whatsapp'); return { ok: true, message: 'WhatsApp settings saved.' }
}
export async function waCheck(): Promise<R> {
  await requireAdmin()
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/wa-dispatch`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY }, body: JSON.stringify({ action: 'status' }), signal: AbortSignal.timeout(8000) })
    const b = await r.json().catch(() => ({}))
    revalidatePath('/settings/whatsapp')
    if (b.connected) return { ok: true, message: `Connected as ${b.number}.` }
    return { ok: false, message: b.reason === 'missing_secrets' ? 'Not connected: the WhatsApp keys are not added in Supabase yet.' : `Not connected: ${b.error ?? 'the sender is not set up yet.'}` }
  } catch { return { ok: false, message: 'The WhatsApp sender is not set up yet.' } }
}
