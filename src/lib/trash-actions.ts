'use server'

import { revalidatePath } from 'next/cache'
import { getMe, requireAdmin } from './session'
import { db } from './supabase'
import type { Result } from './types'

export type TrashKind = 'lead' | 'task' | 'brain_page' | 'daily_update' | 'notification'
export type TrashItem = { id: string; kind: TrashKind; title: string; owner_name: string | null; counts: Record<string, number>; is_sample: boolean; deleted_by_name: string; mine: boolean; deleted_at: string; expires_at: string }
type R = Result & { data?: unknown }
const ok = (message: string, data?: unknown): R => ({ ok: true, message, data })
function err(e: { code?: string; message: string; hint?: string }): R {
  if (e.code === 'P0001' || e.code === '42501') return { ok: false, message: e.message, field: e.hint || undefined }
  console.error('db', e.code, e.message)
  return { ok: false, message: 'Could not delete. Check your internet and try again.' }
}
const refresh = () => revalidatePath('/', 'layout')

export async function trashPreview(kind: TrashKind, ids: string[]) {
  await getMe()
  const { data } = await (await db()).rpc('trash_preview', { p_kind: kind, p_ids: ids })
  return data as Record<string, number> | null
}
export async function moveToTrash(kind: TrashKind, ids: string[]): Promise<R> {
  const { data, error } = await (await db()).rpc('trash_delete', { p_kind: kind, p_ids: ids })
  if (error) return err(error)
  refresh(); return ok(`${data === 1 ? 'Moved' : `${data} moved`} to Trash. You can restore for 30 days.`)
}
export async function deleteNotifications(ids?: number[]): Promise<R> {
  const { data, error } = await (await db()).rpc('notifications_delete', { p_ids: ids ?? null })
  if (error) return err(error)
  refresh(); return ok(`${data} notification${data === 1 ? '' : 's'} moved to Trash.`)
}
export async function restoreTrash(ids: string[]): Promise<R> {
  const { data, error } = await (await db()).rpc('trash_restore', { p_ids: ids })
  if (error) return err(error)
  refresh(); return ok(data === 1 ? 'Restored.' : `${data} items restored.`)
}
/** Admin only, checked again in the database. ids empty = everything in Trash. */
export async function purgeTrash(ids: string[] | null, confirm: string): Promise<R> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('trash_purge', { p_ids: ids, p_confirm: confirm })
  if (error) return err(error)
  await clearPurgedFiles()
  refresh(); return ok(`${data} item${data === 1 ? '' : 's'} deleted for good.`)
}
/** Removes attached files of permanently deleted tasks from storage. */
export async function clearPurgedFiles() {
  await requireAdmin()
  const c = await db()
  const { data } = await c.rpc('files_to_purge')
  const paths = ((data ?? []) as string[])
  if (!paths.length) return
  const { error } = await c.storage.from('attachments').remove(paths)
  if (!error) await c.rpc('files_to_purge', { p_done: paths })
}
export async function deleteAllSamples(): Promise<R> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('admin_sample_delete')
  if (error) return err(error)
  refresh(); return ok('Sample data moved to Trash.', data)
}
