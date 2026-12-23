'use server'

import { revalidatePath } from 'next/cache'
import { apiKey, MODELS, serverSecret, type ModelId } from './brain-ai'
import { testKey } from './brain-provider'
import type { AiAction, Chat, Msg } from './brain-types'
import { addNote, createTask, setTaskStatus } from './lead-actions'
import { getMe, requireAdmin } from './session'
import { db } from './supabase'
import type { Result } from './types'
import { addComment, saveBrain } from './workspace-actions'

type R = Result & { data?: unknown }
const fail = (e: { code?: string; message: string; hint?: string }): R => (e.code === 'P0001' || e.code === '42501' ? { ok: false, message: e.message, field: e.hint || undefined } : { ok: false, message: 'Could not save. Try again.' })

export async function listChats() {
  const me = await getMe()
  const { data } = await (await db()).from('brain_chats').select('id,title,task_id,lead_id,user_id,updated_at').eq('user_id', me.id).order('updated_at', { ascending: false }).limit(50)
  return (data ?? []) as Chat[]
}
export async function openChat(id: string) {
  await getMe()
  const c = await db()
  const [{ data: chat }, { data: messages }] = await Promise.all([c.from('brain_chats').select('id,title,task_id,lead_id,user_id,updated_at').eq('id', id).maybeSingle(), c.from('brain_messages').select('*').eq('chat_id', id).order('id').limit(200)])
  return chat ? { chat: chat as Chat, messages: (messages ?? []) as Msg[] } : null
}
export async function brainStatus() {
  const me = await getMe(); const c = await db()
  const { data } = await c.rpc('ai_status', { p_secret: serverSecret() })
  const s = data as { enabled: boolean; connected: boolean; daily_cap: number; used_today: number; over_cap: boolean } | null
  return { ai: Boolean(s?.enabled && s.connected && !s.over_cap), left: s ? Math.max(0, s.daily_cap - s.used_today) : 0, why: !s?.connected ? 'not_connected' : !s.enabled ? 'off' : s.over_cap ? 'monthly_cap' : null, admin: me.role === 'admin' }
}
export async function rateAnswer(id: number, value: 1 | -1): Promise<R> {
  const { error } = await (await db()).rpc('brain_message_mark', { p_id: id, p_feedback: value })
  return error ? fail(error) : { ok: true, message: value === 1 ? 'Glad it helped.' : 'Thanks. The question is logged so the team can improve Brain.' }
}
/** Runs one suggested action after the person tapped it. Uses the same actions as the rest of the CRM, so the same permissions and the Admin review apply. */
export async function runAiAction(message: number, index: number): Promise<Result> {
  const me = await getMe(); const c = await db()
  const { data: m } = await c.from('brain_messages').select('proposals, brain_chats(user_id)').eq('id', message).maybeSingle()
  const a = (m?.proposals as AiAction[] | undefined)?.[index]
  if (!a || (m?.brain_chats as unknown as { user_id: string })?.user_id !== me.id) return { ok: false, message: 'This suggestion is not available any more.' }
  if (a.done) return { ok: false, message: 'Already done.' }
  let r: Result = null
  if (a.type === 'create_task') r = await createTask({ title: a.title, description: a.text, lead_id: a.lead ?? '', due_at: a.due_in_days != null ? istEvening(a.due_in_days) : '' })
  else if (a.type === 'add_subtasks') {
    const { data: t } = await c.from('tasks').select('id,assignee_id,lead_id,department_id').eq('id', a.id).maybeSingle()
    if (!t) return { ok: false, message: 'That task is not available any more.' }
    const { data: have } = await c.from('tasks').select('title').eq('parent_id', t.id)
    let live = true, n = 0
    for (const s of a.steps) {
      if ((have ?? []).some((x) => x.title === s)) continue        // tapped again after a dropped connection
      const x = await createTask({ title: s, parent_id: t.id, assignee_id: t.assignee_id, lead_id: t.lead_id ?? '', department_id: t.department_id ?? '' })
      if (!x?.ok) return x; n++; live = live && Boolean((x.data as { live?: boolean })?.live)
    }
    r = { ok: true, message: live ? `${n} subtasks added.` : `${n} subtasks sent for Admin review.` }
  } else if (a.type === 'comment_task') r = await addComment(a.id, a.text, [], '')
  else if (a.type === 'comment_lead') r = await addNote(a.id, a.text)
  else if (a.type === 'set_status') r = await setTaskStatus(a.id, a.status, a.text || (a.status === 'completed' ? 'Marked done from Brain chat' : undefined))
  else if (a.type === 'save_to_brain') r = await saveBrain({ title: a.title, body: a.text, section: 'company', page_type: 'page', tags: [], status: 'draft' })
  if (r?.ok) await c.rpc('brain_message_mark', { p_id: message, p_done: index })
  return r
}
const istEvening = (days: number) => `${new Date(Date.now() + 330 * 60000 + days * 864e5).toISOString().slice(0, 10)}T18:30:00+05:30`

/* ---------------- Admin ---------------- */
/** Checks the key that Admin put in Vercel with one tiny question, then switches AI answers on. The key itself is never shown or stored. */
export async function connectAi(): Promise<R> {
  await requireAdmin()
  const c = await db()
  const { data: s } = await c.from('app_settings').select('value').eq('key', 'brain_ai').maybeSingle()
  const model = ((s?.value as { model?: string })?.model ?? 'openai/gpt-oss-120b') as ModelId
  const m = MODELS[model], free = m.provider === 'groq', name = free ? 'Groq' : 'Claude', secret = serverSecret()
  if (!secret || !apiKey(m.provider)) return { ok: false, message: `No key found on the server yet. Add ${free ? 'GROQ_API_KEY' : 'ANTHROPIC_API_KEY'} in Vercel, then redeploy.` }
  const t = await testKey(model)
  if (t.status !== 200 && !(free && t.status === 429)) return { ok: false, message: /credit|billing/i.test(t.detail) ? 'The key works, but the account has no credit.' : t.status === 401 ? `${name} did not accept this key. Copy it again into Vercel, then redeploy.` : t.status === 403 || t.status === 404 ? `This key cannot use ${m.label}. Pick another model below, save, and try again.` : `${name} did not answer. Try again in a minute.` }
  const { error } = await c.rpc('ai_connect', { p_secret: secret })
  if (error) return fail(error)
  revalidatePath('/settings/brain-ai'); return { ok: true, message: 'Connected. Brain now writes answers.' }
}
export async function saveAiSettings(p: { enabled: boolean; model: string; daily_cap: number; monthly_cap_inr: number; usd_inr: number }): Promise<R> {
  await requireAdmin()
  const { error } = await (await db()).rpc('ai_settings_save', { p })
  if (error) return fail(error)
  revalidatePath('/settings/brain-ai'); return { ok: true, message: 'Saved.' }
}
