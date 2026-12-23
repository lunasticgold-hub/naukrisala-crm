'use server'

import { revalidatePath } from 'next/cache'
import { googleReady, sendGmail, site, upcomingEvents, type CalEvent } from './google'
import { getMe, requireAdmin } from './session'
import { db } from './supabase'
import type { Result } from './types'

type R = Result & { data?: unknown }
function err(e: { code?: string; message: string; hint?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined }
  console.error('db', e.code, e.message)
  return { ok: false, message: 'Could not save. Check your internet and try again.' }
}

export async function waMarkManual(id: number): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('wa_mark_manual', { p_id: id })
  if (error) return err(error)
  revalidatePath('/settings/whatsapp'); return { ok: true, message: 'Marked as sent by hand.' }
}
export async function startRecording(meeting: string, source: 'recorder' | 'upload_audio' | 'transcript', file?: string, size?: number): Promise<R> {
  await getMe()
  const { data, error } = await (await db()).rpc('meeting_job_create', { p_meeting: meeting, p_source: source, p_file: file ?? null, p_size: size ?? null })
  if (error) return err(error)
  return { ok: true, message: 'Ready.', data }
}
/** One saved part of a recording. The private link lets only the CRM server fetch it, and ends after 7 days. */
export async function addPart(job: string, n: number, path: string, bytes: number, start: number, seconds: number): Promise<R & { discarded?: boolean }> {
  await getMe()
  const c = await db()
  const { data: link } = await c.storage.from('recordings').createSignedUrl(path, 7 * 86400)
  if (!link?.signedUrl) return { ok: false, message: 'Could not save the recording. Check the internet; it is still on this device.' }
  const { data, error } = await c.rpc('meeting_part_add', { p_job: job, p_n: n, p_path: path, p_bytes: bytes, p_start: start, p_seconds: seconds, p_url: link.signedUrl })
  if (error) return err(error)
  return { ok: true, message: 'Saved.', discarded: Boolean((data as { discarded?: boolean } | null)?.discarded) }
}
export async function finishRecording(job: string, parts: number | null, partial: boolean): Promise<R> {
  await getMe()
  const { error } = await (await db()).rpc('meeting_job_ready', { p_job: job, p_parts: parts, p_partial: partial })
  if (error) return err(error)
  revalidatePath('/meetings', 'layout'); return { ok: true, message: 'The notes will appear here by themselves.' }
}
export async function retryNotes(job: string): Promise<R> {
  await getMe()
  const { error } = await (await db()).rpc('meeting_job_retry', { p_job: job })
  if (error) return err(error)
  return { ok: true, message: 'Trying again.' }
}
export async function cancelRecording(job: string): Promise<R> {
  await getMe()
  const { error } = await (await db()).rpc('meeting_job_cancel', { p_job: job })
  if (error) return err(error)
  revalidatePath(`/meetings`); return { ok: true, message: 'Recording cancelled.' }
}
export async function meetingLive(meeting: string) {
  await getMe()
  const c = await db()
  const [{ data: m }, { data: jobs }] = await Promise.all([
    c.from('meetings').select('bot_status, status, discarded_at').eq('id', meeting).maybeSingle(),
    c.from('meeting_jobs').select('id, status, stage, progress, error, created_at, duration_s, partial, source, parts_n, part_at, next_run_at').eq('meeting_id', meeting).order('created_at', { ascending: false }).limit(5),
  ])
  return { meeting: m, jobs: jobs ?? [] }
}
export async function playUrls(meeting: string): Promise<string[]> {
  await getMe()
  const c = await db(); const { data } = await c.rpc('meeting_recording_parts', { p_meeting: meeting })
  const paths = (data ?? []) as string[]; if (!paths.length) return []
  const { data: links } = await c.storage.from('recordings').createSignedUrls(paths, 3 * 3600)
  return (links ?? []).flatMap((l) => (l.signedUrl ? [l.signedUrl] : []))
}
export async function calendarEvents(): Promise<{ ok: boolean; message?: string; events: CalEvent[] }> {
  await requireAdmin()
  if (!googleReady()) return { ok: false, message: 'Google sign-in is not set up yet.', events: [] }
  try { return { ok: true, events: await upcomingEvents(7) } } catch (e) { return { ok: false, message: (e as Error).message, events: [] } }
}
export async function addCalendarMeeting(e: CalEvent): Promise<R & { id?: string }> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('meeting_from_calendar', { p: { event_id: e.id, title: e.title, link: e.link ?? '', platform: e.platform, starts_at: e.start, ends_at: e.end, team_emails: e.attendees, emails: [] } })
  if (error) return err(error)
  revalidatePath('/meetings'); return { ok: true, message: 'Added to CRM.', id: data as string }
}
export async function googleDisconnect(): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('google_disconnect')
  if (error) return err(error)
  revalidatePath('/settings/note-taker'); return { ok: true, message: 'Google disconnected. To remove access fully, also remove "NaukriSala CRM" at myaccount.google.com/permissions.' }
}
/** Sends notes from the Admin's Gmail, one email per person (so each sees only their own tasks). Only on the Admin's click. */
export async function sendNotesGmail(meeting: string, subject: string, mails: { to: string; text: string }[], content: Record<string, unknown>): Promise<R & { failed?: string[] }> {
  await getMe()
  const c = await db()
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const html = (t: string) => `<div style="font-family:Inter,Arial,sans-serif;max-width:620px;margin:auto;color:#100D0A"><div style="background:#3252A4;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0;font-weight:700">NaukriSala · Meeting notes</div><div style="border:1px solid #e6e0d4;border-top:0;padding:20px;border-radius:0 0 12px 12px;white-space:pre-wrap;line-height:1.5">${esc(t).replace(/(https:\/\/\S+)/g, '<a href="$1" style="color:#3252A4">$1</a>')}</div></div>`
  const sent: string[] = [], failed: string[] = []
  for (const m of mails.slice(0, 50)) {
    try { await sendGmail(m.to, subject, m.text, html(m.text)); sent.push(m.to) } catch (e) { failed.push(`${m.to}: ${(e as Error).message}`) }
    await new Promise((r) => setTimeout(r, 300))
  }
  if (sent.length) await c.rpc('meeting_log_email', { p_id: meeting, p_subject: subject, p_recipients: sent, p_content: content, p_method: 'gmail', p_status: 'sent', p_error: null })
  if (failed.length) await c.rpc('meeting_log_email', { p_id: meeting, p_subject: subject, p_recipients: failed.map((f) => f.split(':')[0]), p_content: content, p_method: 'gmail', p_status: 'failed', p_error: failed.join('; ').slice(0, 500) })
  revalidatePath(`/meetings/${meeting}`)
  return { ok: failed.length === 0, message: failed.length ? `Sent to ${sent.length}. Failed: ${failed.length} (see send log, tap Send again to retry).` : `Sent from your Gmail to ${sent.length} ${sent.length === 1 ? 'person' : 'people'}.`, failed }
}
export async function createLeadOnce(p: Record<string, string>, ref: string): Promise<R & { id?: string }> {
  await getMe()
  if (!p.full_name?.trim()) return { ok: false, message: 'Enter the name.', field: 'full_name' }
  const { data, error } = await (await db()).rpc('lead_create_once', { p, p_ref: ref })
  if (error) return err(error)
  revalidatePath('/', 'layout'); return { ok: true, message: 'Lead added.', id: data as string }
}
export async function adminWhatsapp(): Promise<string | null> {
  await getMe()
  const { data } = await (await db()).rpc('admin_whatsapp')
  return (data as string | null) ?? null
}
export const siteUrl = async () => site()
