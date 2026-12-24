'use server'

import { revalidatePath } from 'next/cache'
import { requireAdmin, getMe } from './session'
import { db } from './supabase'
import type { Outcome, Stage, TaskStatus } from './leads'
import type { Result } from './types'

type R = Result & { id?: string; data?: unknown }
const ok = (message: string, extra: Partial<NonNullable<R>> = {}): R => ({ ok: true, message, ...extra })
function err(e: { code?: string; message: string; hint?: string; details?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined, id: e.details || undefined }
  console.error('db', e.code, e.message)
  return { ok: false, message: 'Could not save. Check your internet and try again.' }
}
const refresh = (id?: string) => { revalidatePath('/', 'layout'); if (id) revalidatePath(`/leads/${id}`) }

export async function createLead(p: Record<string, string>): Promise<R> {
  await getMe()
  if (!p.full_name?.trim()) return { ok: false, message: 'Enter the name.', field: 'full_name' }
  const { data, error } = await (await db()).rpc('lead_create', { p })
  if (error) return err(error)
  refresh()
  return ok('Lead added.', { id: data as string })
}
export async function updateLead(id: string, p: Record<string, string>): Promise<R> {
  const { error } = await (await db()).rpc('lead_update', { p_id: id, p })
  if (error) return err(error)
  refresh(id); return ok('Lead saved.')
}
export async function findMobile(mobile: string) {
  const { data } = await (await db()).rpc('lead_find_mobile', { p_mobile: mobile })
  return data as { valid: boolean; exists?: boolean; id?: string; name?: string; owner?: string } | null
}
export async function setStage(id: string, stage: Stage, reason?: string): Promise<R> {
  const { error } = await (await db()).rpc('lead_set_stage', { p_id: id, p_stage: stage, p_reason: reason ?? null })
  if (error) return err(error)
  refresh(id); return ok('Stage changed.')
}
export async function assignLeads(ids: string[], owner: string | null): Promise<R> {
  const { data, error } = await (await db()).rpc('lead_assign', { p_ids: ids, p_owner: owner })
  if (error) return err(error)
  refresh(ids.length === 1 ? ids[0] : undefined); return ok(owner ? `${data} lead${data === 1 ? '' : 's'} assigned. They get a notification.` : `${data} lead${data === 1 ? '' : 's'} unassigned. Only you can see ${data === 1 ? 'it' : 'them'} now.`)
}
export async function bulkStage(ids: string[], stage: Stage): Promise<R> {
  const { data, error } = await (await db()).rpc('lead_bulk_stage', { p_ids: ids, p_stage: stage })
  if (error) return err(error)
  refresh(); return ok(`${data} lead${data === 1 ? '' : 's'} moved.`)
}
export async function addNote(id: string, text: string): Promise<R> {
  const { error } = await (await db()).rpc('lead_note', { p_id: id, p_text: text })
  if (error) return err(error)
  refresh(id); return ok('Note added.')
}
/** Records that a WhatsApp draft was opened, or that a person confirms they sent it. Never receives the message text. */
export async function waDraftEvent(lead: string, draft: string, event: 'opened' | 'sent', template: string): Promise<R> {
  const { error } = await (await db()).rpc('wa_draft_event', { p_lead: lead, p_draft: draft, p_event: event, p_template: template || null })
  if (error) return err(error)
  refresh(lead); return ok(event === 'sent' ? 'Recorded: Sent · staff confirmed.' : 'Draft opened.')
}
export async function logCall(p: { lead: string; outcome: Outcome; duration: number; note: string; next: string; stage?: Stage; reason?: string; demo?: string }): Promise<R> {
  const { data, error } = await (await db()).rpc('call_log', {
    p_lead: p.lead, p_outcome: p.outcome, p_duration: p.duration, p_note: p.note, p_next: p.next || null,
    p_stage: p.stage ?? null, p_reason: p.reason || null, p_demo_at: p.demo || null,
  })
  if (error) return err(error)
  refresh(p.lead)
  return ok('Saved.', { data })
}
export async function editCallComment(call: string, lead: string, text: string): Promise<R> {
  const { error } = await (await db()).rpc('call_comment_edit', { p_call: call, p_text: text })
  if (error) return err(error)
  refresh(lead); return ok('Comment updated.')
}
/** Leads whose call comments contain this text. */
export async function searchComments(q: string) {
  await getMe()
  const { data } = await (await db()).rpc('lead_comment_search', { p_q: q })
  return (data ?? []) as { lead_id: string; note: string }[]
}
export async function importLeads(rows: Record<string, string>[]): Promise<R> {
  const { data, error } = await (await db()).rpc('lead_import', { p_rows: rows })
  if (error) return err(error)
  refresh(); return ok('Import done.', { data })
}
export async function createTask(p: Record<string, string | boolean>): Promise<R> {
  if (!String(p.title ?? '').trim()) return { ok: false, message: 'Write what needs to be done.', field: 'title' }
  const { data, error } = await (await db()).rpc('task_create', { p })
  if (error) return err(error)
  const d = data as { id: string; live: boolean }
  refresh(p.lead_id ? String(p.lead_id) : undefined)
  return ok(d.live ? 'Task assigned and live.' : 'Sent for Admin review.', { id: d.id, data: d })
}
export async function reviewTasks(ids: string[], action: 'approve' | 'send_back' | 'reject', comment?: string, patch?: Record<string, string>): Promise<R> {
  const { data, error } = await (await db()).rpc('task_review', { p_ids: ids, p_action: action, p_comment: comment ?? null, p_patch: patch ?? null })
  if (error) return err(error)
  refresh(); const n = data as number
  return ok(action === 'approve' ? (n === 1 ? 'Approved. Task is live.' : `${n} tasks approved and live.`) : action === 'send_back' ? 'Sent back with your comment.' : 'Rejected.')
}
export async function resubmitTask(id: string, p: Record<string, string>): Promise<R> {
  const { error } = await (await db()).rpc('task_resubmit', { p_id: id, p })
  if (error) return err(error)
  refresh(); return ok('Sent for Admin review again.')
}
export async function markRead(ids?: number[]): Promise<R> {
  const { error } = await (await db()).rpc('notifications_read', { p_ids: ids ?? null })
  if (error) return err(error)
  refresh(); return ok('Marked as read.')
}
export async function newWebhookKey(): Promise<R> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('admin_new_webhook_token')
  if (error) return err(error)
  return ok('New key made. Copy it now: it is shown only once.', { data })
}
export async function setTaskStatus(id: string, status: TaskStatus, text?: string): Promise<R> {
  const { error } = await (await db()).rpc('task_set_status', { p_id: id, p_status: status, p_text: text ?? null })
  if (error) return err(error)
  refresh(); return ok(status === 'completed' ? 'Done.' : 'Task updated.')
}
export async function undoTask(id: string): Promise<R> {
  const { data, error } = await (await db()).rpc('task_undo', { p_id: id })
  if (error) return err(error)
  refresh(); return ok(data === 'submitted' ? 'Not done any more. The proof is waiting for review again.' : 'Marked not done. It is back in the open tasks.')
}
export async function snoozeTask(id: string, until: string): Promise<R> {
  const { error } = await (await db()).rpc('task_snooze', { p_id: id, p_until: until })
  if (error) return err(error)
  refresh(); return ok('Moved.')
}
export async function saveTemplate(key: string, body: string): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('template_save', { p_key: key, p_body: body })
  if (error) return err(error)
  refresh(); return ok('Template saved.')
}
export async function saveScript(text: string): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).from('app_settings').update({ value: text }).eq('key', 'caller_script')
  if (error) return err(error)
  refresh(); return ok('Script saved.')
}
export async function saveLeadRules(p: { auto_assign: boolean; sla: number; noAnswer: number }): Promise<R> {
  await requireAdmin()
  const c = await db()
  const a = await c.from('app_settings').update({ value: p.auto_assign }).eq('key', 'auto_assign')
  const b = await c.from('app_settings').update({ value: { max_attempts_per_day: 3, no_answer_limit: p.noAnswer, sla_minutes: p.sla } }).eq('key', 'retry_rules')
  if (a.error || b.error) return err((a.error ?? b.error)!)
  refresh(); return ok('Rules saved.')
}
export async function sampleLeads(add: boolean): Promise<R> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('admin_sample_leads', { p_add: add })
  if (error) return err(error)
  refresh(); return ok(add ? `${data} sample leads added.` : `${data} sample leads moved to Trash.`)
}
