'use server'

import { revalidatePath } from 'next/cache'
import { SUPABASE_KEY, SUPABASE_URL } from './env'
import { requireAdmin } from './session'
import { db } from './supabase'
import type { Result } from './types'
import { WHY } from './wa-connect'

export type Setup = { ok: boolean; missing: string[]; partner: boolean; app_id: string | null; config_id: string | null }
type Out = { ok: boolean; code?: string; got?: string | null; clean?: boolean } & Partial<Setup>

/** The receiving function, called with the Admin's own login. It checks the rights again. */
async function call(body: Record<string, string>): Promise<Out> {
  await requireAdmin()
  const { data: { session } } = await (await db()).auth.getSession()
  try {
    const r = await fetch(`${process.env.WA_INTAKE_URL ?? `${SUPABASE_URL}/functions/v1/wa-intake`}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY, authorization: `Bearer ${session?.access_token ?? ''}` }, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(45000) })
    return await r.json()
  } catch { return { ok: false, code: 'server_unreachable' } }
}
const say = (ok: boolean, message: string): Result => { revalidatePath('/', 'layout'); return { ok, message } }
const why = (code?: string) => (WHY[code ?? ''] ?? WHY.save_failed).what

export async function waSetup(): Promise<Setup | null> { const r = await call({ action: 'setup' }); return r.ok ? (r as Setup) : null }
export async function waStart(): Promise<string | null> { await requireAdmin(); const { data } = await (await db()).rpc('wa_connect_start'); revalidatePath('/whatsapp', 'layout'); return (data as string) ?? null }
/** Sent at once: Meta's code works for 30 seconds only. */
export async function waFinish(attempt: string, code: string, waba: string): Promise<{ ok: boolean; code?: string; got?: string | null }> { const r = await call({ action: 'finish', attempt, code, waba }); revalidatePath('/', 'layout'); return { ok: r.ok, code: r.code, got: r.got } }
export async function waPartner(): Promise<{ ok: boolean; code?: string }> { const id = await waStart(); if (!id) return { ok: false, code: 'save_failed' }; const r = await call({ action: 'partner', attempt: id }); revalidatePath('/', 'layout'); return { ok: r.ok, code: r.code } }
export async function waEnd(attempt: string, reason: string, step?: string): Promise<void> { await requireAdmin(); await (await db()).rpc('wa_connect_end', { p_id: attempt, p_reason: reason, p_step: step ?? null }); revalidatePath('/whatsapp', 'layout') }
export async function waCheckConnection(): Promise<Result> { const r = await call({ action: 'check' }); return say(r.ok, r.ok ? 'The connection works. Nothing needs to be done.' : why(r.code)) }
export async function waDisconnect(): Promise<Result> { const r = await call({ action: 'disconnect' }); return say(r.ok, r.ok ? (r.clean ? 'Disconnected. Chats and leads in the CRM stay.' : 'Disconnected in the CRM. Also disconnect on the phone: Settings, Account, Business Platform.') : why(r.code)) }
export async function waSet(p: { paused?: boolean; lead_mode?: 'review' | 'auto' }): Promise<Result> {
  await requireAdmin(); const { error } = await (await db()).rpc('wa_connect_set', { p })
  return say(!error, error ? 'Could not save. Try again.' : p.paused === true ? 'Paused. New WhatsApp messages are not saved in the CRM.' : p.paused === false ? 'Receiving again.' : p.lead_mode === 'auto' ? 'Clear enquiries now become leads by themselves.' : 'Staff confirm each new lead.')
}
