'use server'

import { revalidatePath } from 'next/cache'
import { requireAdmin } from './session'
import { db } from './supabase'
import type { Result } from './types'

type R = Result & { id?: string; data?: unknown }
function err(e: { code?: string; message: string; hint?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined }
  console.error('db', e.code, e.message)
  return { ok: false, message: 'Could not save. Check your internet and try again.' }
}
const refresh = (id?: string) => { revalidatePath('/meetings'); if (id) revalidatePath(`/meetings/${id}`) }

export async function createMeeting(p: Record<string, unknown>): Promise<R> {
  const { data, error } = await (await db()).rpc('meeting_create', { p })
  if (error) return err(error)
  refresh(); return { ok: true, message: 'Meeting added.', id: data as string }
}
export async function removeNoteTaker(id: string, scope: 'this' | 'series' | 'all', keep: boolean, reason: string): Promise<R> {
  const { data, error } = await (await db()).rpc('meeting_remove_bot', { p_id: id, p_scope: scope, p_keep: keep, p_reason: reason || null })
  if (error) return err(error)
  const d = data as { live: boolean; future: number }
  refresh(id)
  return { ok: true, message: scope === 'all' ? 'Note taker paused for all meetings.' : d.live ? (keep ? 'Note taker removed. Notes kept up to now.' : 'Note taker removed. Recording discarded.') : scope === 'series' ? `Removed from this and ${d.future} future meetings.` : 'Note taker will not join this meeting.' }
}
export async function addNoteTaker(id: string, scope: 'this' | 'series' | 'all'): Promise<R> {
  const { error } = await (await db()).rpc('meeting_add_bot', { p_id: id, p_scope: scope })
  if (error) return err(error)
  refresh(id); return { ok: true, message: 'Note taker added back.' }
}
export async function saveNotes(id: string, p: Record<string, unknown>): Promise<R> {
  const { error } = await (await db()).rpc('meeting_save_notes', { p_id: id, p })
  if (error) return err(error)
  refresh(id); return { ok: true, message: 'Notes saved. The earlier version is kept in history.' }
}
export async function logEmail(id: string, subject: string, recipients: string[], content: Record<string, unknown>, method: 'mail_app' | 'gmail', status: 'opened' | 'sent' | 'failed', error?: string): Promise<R> {
  const { error: e } = await (await db()).rpc('meeting_log_email', { p_id: id, p_subject: subject, p_recipients: recipients, p_content: content, p_method: method, p_status: status, p_error: error ?? null })
  if (e) return err(e)
  refresh(id); return { ok: true, message: 'Added to the send log.' }
}
export async function deleteMeeting(id: string, what: 'recording' | 'all'): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('meeting_delete', { p_id: id, p_what: what })
  if (error) return err(error)
  refresh(id); return { ok: true, message: what === 'all' ? 'Meeting deleted.' : 'Recording deleted. Notes kept.' }
}
export async function saveNoteTaker(p: Record<string, unknown>): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('note_taker_save', { p })
  if (error) return err(error)
  revalidatePath('/settings/note-taker'); refresh(); return { ok: true, message: 'Note taker settings saved.' }
}
