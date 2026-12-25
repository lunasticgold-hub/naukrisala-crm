'use server'

import { revalidatePath } from 'next/cache'
import { OPEN, type Line, type Run } from './note-bot'
import { getMe, requireAdmin } from './session'
import { db } from './supabase'
import type { Result } from './types'

type R = Result & { id?: string; data?: unknown }
function err(e: { code?: string; message: string; hint?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined }
  console.error('db', e.code, e.message)
  if (e.code === '23514' && e.message.includes('meetings_title_check')) return { ok: false, message: 'The meeting name needs 2 to 200 letters.', field: 'title' }
  return { ok: false, message: 'Could not save. Check your internet and try again.' }
}
const refresh = (id?: string) => { revalidatePath('/meetings'); if (id) revalidatePath(`/meetings/${id}`) }

export async function createMeeting(p: Record<string, unknown>): Promise<R> {
  const c = await db(), { data, error } = await c.rpc('meeting_create', { p })
  if (error) return err(error)
  const id = data as string; refresh()
  // A Google Meet link: the note taker goes now, or is booked for later. If it cannot, the meeting is still saved and the reason is said.
  if (p.send === true) {
    const later = Boolean(p.starts_at) && new Date(String(p.starts_at)).getTime() > Date.now() + 90_000
    const { error: e } = later ? await c.rpc('meeting_add_bot', { p_id: id, p_scope: 'this' }) : await c.rpc('note_bot_send', { p_meeting: id })
    if (e) return { ok: true, message: `Meeting added, but the note taker is not coming: ${err(e).message}`, id }
    return { ok: true, message: later ? 'Meeting added. The note taker will join by itself.' : 'The note taker is on its way. Admit “NaukriSala Notes” when Google Meet asks.', id }
  }
  return { ok: true, message: 'Meeting added.', id }
}
export async function removeNoteTaker(id: string, scope: 'this' | 'series' | 'all', keep: boolean, reason: string): Promise<R> {
  const { data, error } = await (await db()).rpc('meeting_remove_bot', { p_id: id, p_scope: scope, p_keep: keep, p_reason: reason || null })
  if (error) return err(error)
  const d = data as { live: boolean; future: number }
  refresh(id)
  return { ok: true, message: scope === 'all' ? 'Note taker paused for all meetings.' : d.live ? (keep ? 'The note taker is leaving. Notes are made from what it heard so far.' : 'Note taker removed. Nothing was kept.') : scope === 'series' ? `Removed from this and ${d.future} future meetings.` : 'Note taker will not join this meeting.' }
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

// ---- "NaukriSala Notes", the AI participant
export async function sendNoteTaker(id: string): Promise<R> {
  const { error } = await (await db()).rpc('note_bot_send', { p_meeting: id })
  if (error) return err(error)
  refresh(id); return { ok: true, message: 'The note taker is on its way. Admit “NaukriSala Notes” when Google Meet asks.', id }
}
/** What the meeting page asks for every few seconds while the note taker is at work. */
export async function noteLive(id: string) {
  await getMe()
  const c = await db()
  const { data: run } = await c.from('note_bot_runs').select('id, state, why, join_at, until, partial, left_n, lost, timeline').eq('meeting_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle<Run>()
  const { data: lines } = run && OPEN.includes(run.state) ? await c.from('note_bot_lines').select('id, speaker, text, start_s, end_s, unclear').eq('run_id', run.id).order('start_s').limit(3000).returns<Line[]>() : { data: [] }
  return { run, lines: lines ?? [] }
}
export async function noteKey(): Promise<R> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('note_bot_key_new')
  if (error) return err(error)
  revalidatePath('/settings/note-taker'); return { ok: true, message: 'New key made. The old one stopped working.', data }
}
export async function noteSwitch(on: boolean): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('note_bot_switch', { p_on: on })
  if (error) return err(error)
  revalidatePath('/settings/note-taker'); refresh(); return { ok: true, message: on ? 'The note taker is on. It joins the Google Meets in your calendar.' : 'The note taker is off.' }
}
export async function noteCheck(): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('note_bot_check')
  if (error) return err(error)
  return { ok: true, message: 'Check asked for. The answer shows here in about a minute.' }
}
