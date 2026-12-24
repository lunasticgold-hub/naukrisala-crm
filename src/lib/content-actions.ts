'use server'

import { revalidatePath } from 'next/cache'
import { getMe } from './session'
import { db } from './supabase'
import type { Result } from './types'
import type { Fields } from './content'

type R = Result & { data?: unknown }
function err(e: { code?: string; message: string; hint?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined }
  console.error('db', e.code) // never the text: drafts are private
  return { ok: false, message: 'Could not save. Check your internet and try again.' }
}
/** Every rule is checked again in the database, whoever calls this. */
async function run(fn: string, args: Record<string, unknown>, message: string, id?: string): Promise<R> {
  await getMe()
  const { data, error } = await (await db()).rpc(fn, args)
  if (error) return err(error)
  if (id) { revalidatePath('/', 'layout') }
  return { ok: true, message, data }
}
export type BriefIn = Record<string, string | string[]>
export async function assignContent(p: BriefIn): Promise<R> { return run('content_assign', { p }, 'Assigned. They get a notification.', String(p.id)) }
export async function saveBrief(id: string, p: BriefIn): Promise<R> { return run('content_brief_save', { p_id: id, p }, 'Brief saved.', id) }
export async function cancelContent(id: string, why: string): Promise<R> { return run('content_cancel', { p_id: id, p_why: why }, 'Topic cancelled.', id) }
export async function deleteContent(id: string): Promise<R> { return run('content_delete', { p_id: id }, 'Deleted for good.', id) }
export async function saveDraft(id: string, rev: number, fields: Fields): Promise<R> { return run('content_draft_save', { p_id: id, p_rev: rev, p_fields: fields }, 'Draft saved.') }
export async function draftProblems(id: string): Promise<string[] | null> { const r = await run('content_check_draft', { p_id: id }, ''); return r?.ok ? (r.data as string[]) : null }
export async function submitContent(id: string, base: number, rev: number): Promise<R> { return run('content_submit', { p_id: id, p_base: base, p_rev: rev }, 'Submitted. Tanisha and Abhigyan are told.', id) }
export async function beginUpload(id: string, kind: string, name: string, mime: string, bytes: number, slot = 1): Promise<R> { return run('content_media_begin', { p_id: id, p_kind: kind, p_name: name, p_mime: mime, p_bytes: bytes, p_slot: slot }, '') }
export async function finishUpload(media: string, w: number | null, h: number | null, s: number | null, id: string): Promise<R> { const r = await run('content_media_done', { p_media: media, p_width: w, p_height: h, p_seconds: s }, 'Uploaded.', id); return r?.ok && r.data ? { ok: false, message: String(r.data) } : r }
export async function removeMedia(media: string, id: string): Promise<R> { return run('content_media_remove', { p_media: media }, 'Removed from the draft.', id) }
export async function orderMedia(id: string, ids: string[]): Promise<R> { return run('content_media_order', { p_id: id, p_ids: ids }, 'Order saved.', id) }
export async function addContentComment(p: { key: string; id: string; n: number; field: string; at: number | null; body: string; must: boolean; parent?: string }): Promise<R> {
  return run('content_comment', { p_key: p.key, p_id: p.id, p_n: p.n, p_field: p.field, p_at: p.at, p_body: p.body, p_must: p.must, p_parent: p.parent ?? null }, p.parent ? 'Reply sent.' : 'Comment added.', p.id)
}
export async function setContentComment(comment: string, p: { fixed?: boolean; must_fix?: boolean }, id: string): Promise<R> { return run('content_comment_set', { p_comment: comment, p }, 'Saved.', id) }
export async function setCheck(id: string, n: number, key: string, value: string): Promise<R> { return run('content_check_set', { p_id: id, p_n: n, p_key: key, p_value: value }, 'Saved.', id) }
export async function pickCover(id: string, n: number, cover: string): Promise<R> { return run('content_cover_pick', { p_id: id, p_n: n, p_cover: cover }, 'Cover chosen.', id) }
export async function requestChanges(id: string, n: number, note: string): Promise<R> { return run('content_request_changes', { p_id: id, p_n: n, p_note: note }, 'Changes requested. They get one notification.', id) }
export async function approveContent(id: string, n: number, stage: 'production' | 'final'): Promise<R> { return run('content_approve', { p_id: id, p_n: n, p_stage: stage }, stage === 'final' ? 'Final approval recorded.' : 'Production approved.', id) }
export async function scheduleContent(id: string, n: number, at: string | null): Promise<R> { return run('content_schedule', { p_id: id, p_n: n, p_at: at }, at ? 'Posting time saved. You post it by hand.' : 'Posting time removed.', id) }
export async function publishContent(id: string, n: number, platform: string, url: string, at: string): Promise<R> { return run('content_publish', { p_id: id, p_n: n, p_platform: platform, p_url: url, p_at: at || null }, 'Recorded as published.', id) }
export async function freeSpace(): Promise<R> { const r = await run('content_free_space', {}, '', 'x'); return r?.ok ? { ...r, message: `${(Number(r.data) / 1048576).toFixed(0)} MB will be free within the hour.` } : r }
