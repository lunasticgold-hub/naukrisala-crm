'use server'

import { randomBytes } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { createCallEvent, deleteCallEvent, founderBusy, moveCallEvent } from './google'
import { SUPABASE_KEY, SUPABASE_URL } from './env'
import { getMe } from './session'
import { db } from './supabase'
import type { Result } from './types'
import type { BrainHit, FounderCall } from './workspace'

type R = Result & { data?: unknown }
const ok = (message: string, data?: unknown): R => ({ ok: true, message, data })
function err(e: { code?: string; message: string; hint?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined }
  console.error('db', e.code, e.message)
  return { ok: false, message: 'Could not save. Check your internet and try again.' }
}
async function wake() {
  try { await fetch(`${SUPABASE_URL}/functions/v1/wa-dispatch`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY }, body: '{}', signal: AbortSignal.timeout(1500) }) } catch { /* retries by itself */ }
}
const call = async (fn: string, args: Record<string, unknown>) => (await db()).rpc(fn, args)
const paths = (...p: string[]) => p.forEach((x) => revalidatePath(x))

/* ---------------- tasks ---------------- */
export type Comment = { id: number; author_id: string | null; author_name: string; body: string | null; mentions: string[]; link_url: string | null; file_path: string | null; file_name: string | null; file_type: string | null; created_at: string; file_url?: string | null }
export async function taskDetail(id: string) {
  await getMe()
  const c = await db()
  const [{ data: task }, { data: comments }, { data: subtasks }] = await Promise.all([
    c.from('tasks').select('*').eq('id', id).maybeSingle(),
    c.from('task_comments').select('*').eq('task_id', id).order('id'),
    c.from('tasks').select('id,title,status,approval_status').eq('parent_id', id).neq('status', 'cancelled').order('created_at'),
  ])
  if (!task) return null
  const list = (comments ?? []) as Comment[]
  for (const x of list) if (x.file_path) { const { data } = await c.storage.from('attachments').createSignedUrl(x.file_path, 3600).catch(() => ({ data: null })); x.file_url = data?.signedUrl ?? null }
  const brain = task.brain_page_id ? (await c.from('brain_pages').select('id,title').eq('id', task.brain_page_id).maybeSingle()).data : null
  return { task, comments: list, brain, subtasks: subtasks ?? [] }
}
export async function setProgress(id: string, pct: number): Promise<R> {
  const { error } = await call('task_set_progress', { p_id: id, p_percent: Math.round(pct) })
  if (error) return err(error)
  paths('/tasks', '/'); return ok(`Progress saved: ${Math.round(pct)}%.`)
}
export async function addComment(task: string, body: string, mentions: string[], link: string, file?: { path: string; name: string; type: string } | null): Promise<R> {
  const { error } = await call('task_comment_add', { p_task: task, p_body: body, p_mentions: mentions, p_link: link || null, p_file_path: file?.path ?? null, p_file_name: file?.name ?? null, p_file_type: file?.type ?? null })
  if (error) return err(error)
  void wake(); paths('/tasks'); return ok(mentions.length ? 'Comment added. Mentioned people are notified.' : 'Comment added.')
}
export async function setTaskMeta(id: string, p: Record<string, string | boolean | null>): Promise<R> {
  const { error } = await call('task_set_meta', { p_id: id, p })
  if (error) return err(error)
  paths('/tasks'); return ok('Saved.')
}

/* ---------------- announcements, feedback, goals ---------------- */
export async function postAnnouncement(p: { title: string; body: string; department_id: string; pin_days: string }): Promise<R> {
  const { error } = await call('announcement_post', { p })
  if (error) return err(error)
  void wake(); paths('/', '/departments'); return ok('Posted and pinned. Everyone in the audience is notified.')
}
export async function removeAnnouncement(id: string, unpinOnly: boolean): Promise<R> {
  const { error } = await call('announcement_remove', { p_id: id, p_unpin_only: unpinOnly })
  if (error) return err(error)
  paths('/'); return ok(unpinOnly ? 'Unpinned.' : 'Deleted.')
}
export async function addFeedback(user: string, body: string): Promise<R> {
  const { error } = await call('feedback_add', { p_user: user, p_body: body })
  if (error) return err(error)
  paths(`/team/${user}`); return ok('Feedback saved. Only they, their managers and Admin can see it.')
}
export async function saveGoal(p: Record<string, string>): Promise<R> {
  const { error } = await call('goal_save', { p })
  if (error) return err(error)
  paths('/people', `/team/${p.user_id}`); return ok('Goal saved.')
}
export async function updateGoal(id: string, actual: number, proof: string, remove = false): Promise<R> {
  const { error } = await call('goal_update', { p_id: id, p_actual: actual, p_proof: proof || null, p_remove: remove })
  if (error) return err(error)
  paths('/people'); return ok(remove ? 'Goal removed.' : 'Progress saved.')
}

/* ---------------- Admin: organisation ---------------- */
export async function saveProfile(id: string, p: Record<string, unknown>): Promise<R> {
  const { error } = await call('admin_set_profile', { p_id: id, p })
  if (error) return err(error)
  paths('/people', `/team/${id}`, '/settings/organisation'); return ok('Saved.')
}
export async function saveLines(id: string, lines: { manager_id: string; type: 'solid' | 'dotted' }[]): Promise<R> {
  const { error } = await call('admin_set_lines', { p_id: id, p_lines: lines })
  if (error) return err(error)
  paths('/people', `/team/${id}`, '/settings/organisation'); return ok('Reporting lines saved.')
}
export async function saveDepartment(p: Record<string, string>): Promise<R> {
  const { error } = await call('admin_save_department', { p })
  if (error) return err(error)
  paths('/departments', '/settings/organisation', '/people'); return ok('Department saved.')
}
export async function savePlaceholder(p: Record<string, string | boolean>): Promise<R> {
  const { error } = await call('admin_save_placeholder', { p })
  if (error) return err(error)
  paths('/people', '/settings/organisation'); return ok(p.remove ? 'Removed from the chart.' : 'Saved.')
}
export async function saveKpi(p: Record<string, string | boolean>): Promise<R> {
  const { error } = await call('kpi_save', { p })
  if (error) return err(error)
  paths('/settings/organisation', '/departments'); return ok(p.remove ? 'Removed.' : 'Saved.')
}
export async function saveProgressSettings(p: Record<string, number>): Promise<R> {
  const { error } = await call('progress_settings_save', { p })
  if (error) return err(error)
  paths('/people', '/'); return ok('Thresholds saved.')
}

/* ---------------- Brain ---------------- */
export async function saveBrain(p: Record<string, unknown>): Promise<R> {
  const { data, error } = await call('brain_save', { p })
  if (error) return err(error)
  const d = data as { id: string; status: string }
  paths('/brain', `/brain/${d.id}`)
  return ok(d.status === 'proposed' ? 'Sent as a suggested edit. The department lead will publish it.' : d.status === 'published' ? 'Published.' : 'Saved as a draft.', d)
}
export async function setBrainStatus(id: string, status: string, pinned?: boolean): Promise<R> {
  const { error } = await call('brain_set_status', { p_id: id, p_status: status, p_pinned: pinned ?? null })
  if (error) return err(error)
  paths('/brain', `/brain/${id}`); return ok(status === 'published' ? 'Published.' : status === 'archived' ? 'Archived.' : 'Saved.')
}
export async function decideBrain(versionId: number, accept: boolean, note: string, page: string): Promise<R> {
  const { error } = await call('brain_decide', { p_version: versionId, p_accept: accept, p_note: note || null })
  if (error) return err(error)
  paths(`/brain/${page}`, '/brain'); return ok(accept ? 'Suggestion published.' : 'Suggestion declined.')
}
export async function restoreBrain(page: string, version: number): Promise<R> {
  const { error } = await call('brain_restore', { p_page: page, p_version: version })
  if (error) return err(error)
  paths(`/brain/${page}`); return ok(`Version ${version} restored as a new version.`)
}
export async function brainHelpful(page: string, helpful: boolean): Promise<R> {
  const { error } = await call('brain_feedback_set', { p_page: page, p_helpful: helpful })
  if (error) return err(error)
  return ok('Thanks for the feedback.')
}
export async function searchBrain(q: string, section?: string): Promise<BrainHit[]> {
  await getMe()
  const { data } = await call('brain_search', { p_q: q, p_section: section || null, p_limit: 25 })
  return (data ?? []) as BrainHit[]
}
export async function askBrain(q: string): Promise<R> {
  const { data, error } = await call('brain_ask', { p_q: q })
  if (error) return err(error)
  const d = data as { id: string; status: string; ai: boolean }
  const hits = d.status === 'no_answer' ? [] : ((await call('brain_search', { p_q: q, p_limit: 5, p_published_only: true })).data ?? []) as BrainHit[]
  return ok('', { ...d, hits })
}
export async function pollQuestion(id: string) {
  await getMe()
  const c = await db()
  const { data: q } = await c.from('brain_questions').select('id,status,answer,cited_ids').eq('id', id).maybeSingle()
  if (!q) return null
  const cited = q.cited_ids?.length ? ((await c.from('brain_pages').select('id,title').in('id', q.cited_ids)).data ?? []) : []
  return { ...q, cited }
}
export async function markQuestion(id: string, helpful: boolean): Promise<R> {
  const { error } = await call('brain_question_mark', { p_id: id, p_helpful: helpful })
  if (error) return err(error)
  return ok(helpful ? 'Glad it helped.' : 'Logged as unanswered. Admin and Tanisha will add a page for it.')
}
export async function resolveQuestion(id: string, page: string | null): Promise<R> {
  const { error } = await call('brain_question_resolve', { p_id: id, p_page: page })
  if (error) return err(error)
  paths('/brain'); return ok(page ? 'Linked. The person who asked is notified.' : 'Marked as done.')
}
export async function meetingToBrain(meeting: string): Promise<R> {
  const { data, error } = await call('brain_from_meeting', { p_meeting: meeting })
  if (error) return err(error)
  paths('/brain', `/meetings/${meeting}`); return ok('Saved to Brain → Meeting notes.', data)
}

/* ---------------- Schedule a call with Abhigyan ---------------- */
export type Slot = { starts_at: string; ends_at: string }
/** Free slots: availability minus booked calls, blocks and buffer (database), minus busy times on Abhigyan's Google Calendar. */
export async function freeSlots(from?: string, days = 14, ignore?: string): Promise<{ slots: Slot[]; calendar: boolean }> {
  await getMe()
  const { data } = await call('founder_slots', { p_from: from ?? null, p_days: days, p_ignore: ignore ?? null })
  const slots = (data ?? []) as Slot[]
  if (!slots.length) return { slots, calendar: false }
  const busy = await founderBusy(new Date(slots[0].starts_at), new Date(slots[slots.length - 1].ends_at)).catch(() => null)
  if (!busy) return { slots, calendar: false }
  const clash = (s: Slot) => busy.some((b) => new Date(b.start) < new Date(s.ends_at) && new Date(b.end) > new Date(s.starts_at))
  return { slots: slots.filter((s) => !clash(s)), calendar: true }
}
async function busyAt(start: string, end: string) {
  const busy = await founderBusy(new Date(start), new Date(end)).catch(() => null)
  return Boolean(busy?.some((b) => new Date(b.start) < new Date(end) && new Date(b.end) > new Date(start)))
}
/** Meeting link: Google Meet on Abhigyan's calendar when Google is connected, otherwise a Jitsi room. */
async function attachLink(id: string) {
  const c = await db()
  const { data: fc } = await c.from('founder_calls').select('*').eq('id', id).maybeSingle<FounderCall>()
  if (!fc || fc.meet_link || fc.status !== 'confirmed') return fc?.meet_link ?? null
  const [{ data: mem }, { data: fs }] = await Promise.all([
    c.from('users').select('full_name,email,has_real_email').eq('id', fc.member_id).maybeSingle(),
    c.rpc('founder_public'),
  ])
  const name = mem?.full_name ?? (await c.rpc('person_card', { p_id: fc.member_id })).data?.full_name ?? 'Team member'
  const ev = await createCallEvent({ id: fc.id, title: `NaukriSala: ${name} × ${String((fs as { founder_name?: string })?.founder_name ?? 'Abhigyan').split(' ')[0]}`,
    description: `${fc.agenda}\n\nBooked in NaukriSala CRM.`, start: fc.starts_at, end: fc.ends_at, attendee: mem?.has_real_email ? mem.email : null }).catch(() => null)
  let link = ev?.link ?? null; let kind = 'google_meet'
  if (!link) { kind = 'jitsi'; link = ((await c.rpc('jitsi_room')).data as string | null) ?? `https://meet.jit.si/NaukriSala-${randomBytes(6).toString('hex')}` }
  await c.rpc('founder_call_set_link', { p_id: id, p_link: link, p_event_id: ev?.eventId ?? null, p_kind: kind })
  return link
}
export async function bookCall(p: { starts_at: string; topic_type: string; agenda: string; linked_task_id: string; note_taker_on: boolean; urgent?: boolean; urgent_reason?: string }): Promise<R> {
  if (!p.urgent && await busyAt(p.starts_at, new Date(new Date(p.starts_at).getTime() + 30 * 60000).toISOString())) return { ok: false, message: 'Abhigyan is busy at that time on his calendar. Pick another slot.', field: 'slot' }
  const { data, error } = await call('founder_call_book', { p })
  if (error) return err(error)
  const d = data as { id: string; status: string; meeting_id: string | null }
  const link = d.status === 'confirmed' ? await attachLink(d.id) : null
  void wake(); paths('/schedule', '/')
  return ok(d.status === 'confirmed' ? 'Booked. Both of you get reminders 1 hour and 10 minutes before.' : 'Request sent. You will be notified when Abhigyan approves it.', { ...d, link })
}
export async function decideCall(id: string, approve: boolean, reason: string): Promise<R> {
  const { error } = await call('founder_call_decide', { p_id: id, p_approve: approve, p_reason: reason || null })
  if (error) return err(error)
  if (approve) await attachLink(id)
  void wake(); paths('/schedule', '/'); return ok(approve ? 'Approved. They are notified.' : 'Declined. They see your reason and the next free slots.')
}
export async function rescheduleCall(id: string, startsAt: string, reason: string): Promise<R> {
  const { data, error } = await call('founder_call_reschedule', { p_id: id, p_starts_at: startsAt, p_reason: reason || null })
  if (error) return err(error)
  const d = data as { starts_at: string; ends_at: string; event_id: string | null }
  if (d.event_id) await moveCallEvent(d.event_id, d.starts_at, d.ends_at)
  void wake(); paths('/schedule', '/'); return ok('Moved. The other person is notified.')
}
export async function cancelCall(id: string, reason: string): Promise<R> {
  const { data, error } = await call('founder_call_cancel', { p_id: id, p_reason: reason || null })
  if (error) return err(error)
  const ev = (data as { event_id: string | null }).event_id
  if (ev) await deleteCallEvent(ev)
  void wake(); paths('/schedule', '/'); return ok('Cancelled. The slot is free again.')
}
export async function noShowCall(id: string): Promise<R> {
  const { error } = await call('founder_call_no_show', { p_id: id })
  if (error) return err(error)
  paths('/schedule'); return ok('Marked as no-show.')
}
export async function saveOutcome(id: string, type: string, text: string): Promise<R> {
  const { error } = await call('founder_call_outcome', { p_id: id, p_type: type, p_text: text })
  if (error) return err(error)
  void wake(); paths('/schedule'); return ok('Outcome saved.')
}
export async function saveFounderSettings(p: Record<string, unknown>): Promise<R> {
  const { error } = await call('founder_settings_save', { p })
  if (error) return err(error)
  paths('/schedule', '/settings/schedule'); return ok('Availability saved.')
}
export async function blockTime(starts: string, ends: string, reason: string, remove?: number): Promise<R> {
  const { error } = await call('founder_block', { p_starts: starts || null, p_ends: ends || null, p_reason: reason || null, p_remove: remove ?? null })
  if (error) return err(error)
  paths('/schedule', '/settings/schedule'); return ok(remove ? 'Block removed.' : 'Time blocked. Nobody can book it.')
}
