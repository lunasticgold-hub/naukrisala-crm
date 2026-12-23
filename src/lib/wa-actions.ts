'use server'

import { revalidatePath } from 'next/cache'
import type { Lead, Template } from './leads'
import { getMe } from './session'
import { db } from './supabase'
import type { Result } from './types'
import { classify, type Category, type ChatMsg, type Evidence } from './wa-classify'

export type WaRow = { id: string; name: string; phone: string | null; category: Category; course: string | null; summary: string | null; needs_review: boolean; review_reason: string | null; is_spam: boolean; done: boolean; source: 'connected' | 'pasted'; lead_id: string | null; last_message_at: string | null; pending: boolean }
export type WaMsg = { id: number; direction: 'in' | 'out'; kind: string; body: string; sender_name: string | null; observed: boolean; sent_at: string }
export type WaOpen = WaRow & { evidence: Evidence[]; confidence: number; classified_by: 'rules' | 'staff'; category_locked: boolean; msgs: WaMsg[]; lead: Lead | null; owner: string | null; templates: Template[]; courses: string[]; can_sort: boolean }
type R = Result & { id?: string }
const say = (e: { code?: string; message: string; hint?: string }): R => ({ ok: false, message: e.code === 'P0001' || e.code === '42501' ? e.message : 'Could not save. Check your internet and try again.', field: e.hint || undefined })
const done = (message: string, id?: string): R => { revalidatePath('/', 'layout'); return { ok: true, message, id } }
const rpc = async (fn: string, args: object) => { await getMe(); return (await db()).rpc(fn, args) }

export async function waList(): Promise<WaRow[]> { return ((await rpc('wa_list', {})).data ?? []) as WaRow[] }
export async function waOpen(id: string): Promise<WaOpen | null> {
  const me = await getMe()
  const c = await db(), { data: v } = await c.from('wa_conversations').select('*').eq('id', id).maybeSingle()
  if (!v) return null
  const [{ data: m }, { data: lead }, { data: t }, { data: cs }, { data: st }] = await Promise.all([
    c.from('wa_messages').select('id, direction, kind, body, sender_name, observed, sent_at').eq('conv_id', id).order('sent_at', { ascending: false }).order('id', { ascending: false }).limit(200),
    v.lead_id ? c.from('leads').select('*').eq('id', v.lead_id).maybeSingle<Lead>() : Promise.resolve({ data: null }), c.from('templates').select('key, name, body').order('sort').returns<Template[]>(), c.from('courses').select('name').order('sort'), c.rpc('wa_state')])
  const { data: o } = lead?.owner_id ? await c.from('users').select('full_name').eq('id', lead.owner_id).maybeSingle() : { data: null }
  return { ...v, lead_id: lead?.id ?? null, name: lead?.full_name ?? v.display_name ?? v.phone ?? 'Unknown contact', msgs: ((m ?? []) as WaMsg[]).reverse(), lead, owner: o?.full_name ?? null, pending: (m ?? []).some((x) => x.direction === 'in' && x.id > v.classified_upto), can_sort: me.role !== 'caller' || Boolean((st as { paste?: boolean } | null)?.paste), templates: t ?? [], courses: (cs ?? []).map((x) => x.name) }
}
/** Paste chat: stores the messages, then the server sorts them. A changed category or course counts as a staff decision. */
export async function waPaste(p: { name: string; phone: string; messages: (ChatMsg & { sender?: string })[]; category?: Category; course?: string | null }): Promise<R> {
  const { data, error } = await rpc('wa_paste', { p: { name: p.name, phone: p.phone, messages: p.messages } })
  if (error) return say(error)
  const d = data as { conv: string; upto: number; enrolled: boolean; courses: string[]; messages: ChatMsg[]; added: number }
  if (p.category) { const { error: e } = await rpc('wa_review', { p_id: d.conv, p_category: p.category, p_course: p.course ?? '' }); if (e) return say(e) }
  const { error: e } = await rpc('wa_paste_classified', { p_conv: d.conv, p_result: classify(d.messages, { enrolled: d.enrolled, courses: d.courses }), p_upto: d.upto })
  if (e) return say(e)
  return done(d.added ? `Chat saved: ${d.added} new message${d.added === 1 ? '' : 's'}.` : 'This chat was already saved. Nothing added.', d.conv)
}
/** Sorting did not finish when the message arrived. The stored messages are sorted again; staff corrections stay. */
export async function waResort(id: string): Promise<R> {
  const { data, error } = await rpc('wa_resort', { p_id: id }); if (error) return say(error)
  const d = data as { upto: number; enrolled: boolean; courses: string[]; messages: ChatMsg[] }
  const { error: e } = await rpc('wa_paste_classified', { p_conv: id, p_result: classify(d.messages, { enrolled: d.enrolled, courses: d.courses }), p_upto: d.upto })
  return e ? say(e) : done('Sorted.')
}
export async function waReview(id: string, category: Category, course: string): Promise<R> { const { error } = await rpc('wa_review', { p_id: id, p_category: category, p_course: course }); return error ? say(error) : done('Saved. Later messages will not change this.') }
export async function waMakeLead(id: string, name: string, mobile: string): Promise<R> { const { error } = await rpc('wa_make_lead', { p_id: id, p_name: name, p_mobile: mobile }); return error ? say(error) : done('Lead created.') }
export async function waLink(id: string, lead: string, trashOld: boolean): Promise<R> { const { data, error } = await rpc('wa_link', { p_id: id, p_lead: lead, p_trash_old: trashOld }); return error ? say(error) : done(data === id ? 'Linked to this lead.' : 'Merged with the chat of this lead.', data as string) }
export async function waDone(id: string, v: boolean): Promise<R> { const { error } = await rpc('wa_done', { p_id: id, p_done: v }); return error ? say(error) : done(v ? 'Marked as done.' : 'Opened again.') }
export async function waDelete(id: string): Promise<R> { const { error } = await rpc('wa_delete', { p_id: id }); return error ? say(error) : done('Chat deleted from the CRM.') }
export async function waFindLeads(q: string): Promise<{ id: string; full_name: string; mobile: string; course: string | null }[]> {
  await getMe()
  const s = q.replace(/[^\p{L}\p{M}\p{N} ]/gu, '').trim(); if (s.length < 3) return []
  const digits = s.replace(/\D/g, ''), c = (await db()).from('leads').select('id, full_name, mobile, course').limit(8)
  return (await (digits.length >= 4 ? c.or(`mobile.ilike.%${digits.slice(-10)}%,whatsapp.ilike.%${digits.slice(-10)}%`) : c.ilike('full_name', `%${s}%`))).data ?? []
}
