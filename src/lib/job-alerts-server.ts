import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createHash, timingSafeEqual } from 'node:crypto'
import { unstable_cache } from 'next/cache'
import { NextResponse } from 'next/server'
import { buildQueue, freshJobs, groupSignups, waLink, type FeedJob, type Group, type Signup, type Subscriber } from './job-alerts'
import { db } from './supabase'
import type { Role } from './types'

// SUPABASE_NS_URL and SUPABASE_NS_SERVICE_KEY open the WEBSITE's database. They are read only here, on the server, and never logged or returned.
const FEED = process.env.JOBS_FEED_URL || 'https://naukrisala.in/jobs.json'
export const missingSetup = () => (['SUPABASE_NS_URL', 'SUPABASE_NS_SERVICE_KEY', 'CRON_SECRET'] as const).filter((k) => !process.env[k]?.trim())
/** Shows the CRM database that this server is asking. Only its hash is stored there. */
export const proof = () => createHash('sha256').update(`naukrisala-job-alerts:${process.env.CRON_SECRET}`).digest('hex')
const site = () => createClient(process.env.SUPABASE_NS_URL!.trim(), process.env.SUPABASE_NS_SERVICE_KEY!.trim(), { auth: { persistSession: false, autoRefreshToken: false } })

/** A problem to show to the person. The text never holds a phone number or a key. */
export class Oops extends Error { constructor(message: string, public status = 400, public hint?: string) { super(message) } }
const SITE_DOWN = 'The website’s signup list did not answer. Try again in a minute.'
export function fail(e: unknown) {
  if (e instanceof Oops) return NextResponse.json({ message: e.message, hint: e.hint }, { status: e.status })
  console.error('job-alerts', e instanceof Error ? e.name : 'error') // no details: they could hold personal data
  return NextResponse.json({ message: 'Something went wrong. Try again.' }, { status: 500 })
}
export type Sender = { c: SupabaseClient; id: string; role: Role }
/** Every Job Alerts route starts here: signed in, active, and allowed by the Admin. The database checks the same again. */
export async function sender(setup = true): Promise<Sender> {
  const c = await db(); const { data } = await c.auth.getUser()
  if (!data.user) throw new Oops('Your login ended. Log in again.', 401)
  const { data: me } = await c.from('users').select('id, role, is_active, removed_at, must_change_password, can_send_job_alerts').eq('id', data.user.id).maybeSingle()
  if (!me || !me.is_active || me.removed_at || me.must_change_password || !me.can_send_job_alerts) throw new Oops('You do not have access to Job Alerts.', 403)
  if (setup && missingSetup().length) throw new Oops('Job Alerts is not connected yet. Abhigyan has to add the settings in Vercel.', 503, 'setup')
  return { c: c as unknown as SupabaseClient, id: me.id, role: me.role as Role }
}
export async function call<T = unknown>(c: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await c.rpc(fn, { p_proof: proof(), ...args })
  if (!error) return data as T
  if (error.code === '42501') throw new Oops('You do not have access to Job Alerts.', 403)
  if (error.code === 'P0001') throw new Oops(error.message, error.hint === 'taken' ? 409 : error.hint === 'setup' ? 503 : 400, error.hint || undefined)
  console.error('job-alerts db', error.code); throw new Oops('The CRM could not save this. It is not your internet. Try again, and tell Abhigyan if it stays.', 500)
}
/** The Admin opening Job Alerts tells the database which server may call it. */
export async function linkJobAlerts(role: Role) { if (role === 'admin' && !missingSetup().length) await (await db()).rpc('job_alerts_link', { p_proof: proof() }) }
export const cronAllowed = (req: Request) => {
  const secret = process.env.CRON_SECRET?.trim(); if (!secret) return false
  const h = (x: string) => createHash('sha256').update(x).digest(); return timingSafeEqual(h(req.headers.get('authorization') ?? ''), h(`Bearer ${secret}`))
}

/** The website's answers come at most 1,000 rows at a time. */
async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) { const { data, error } = await page(from, from + 999); if (error) throw new Oops(SITE_DOWN, 502); out.push(...((data ?? []) as T[])); if ((data?.length ?? 0) < 1000) return out }
}
const signups = () => all<Signup>((a, b) => site().from('ns_job_alerts').select('id, name, whatsapp, track, created_at, opted_out').order('id').range(a, b))
async function sends(ids: number[]) {
  const out: { alert_id: number; job_id: string; sent_at: string }[] = []
  for (let i = 0; i < ids.length; i += 200) out.push(...await all<(typeof out)[number]>((a, b) => site().from('ns_job_alert_sends').select('id, alert_id, job_id, sent_at').in('alert_id', ids.slice(i, i + 200)).order('id').range(a, b)))
  return out
}
const istDate = (d: Date | string) => new Date(new Date(d).getTime() + 330 * 60000).toISOString().slice(0, 10)
/** About 11 MB, so it is read here and only the jobs of the last days are kept, for at most an hour. */
const feed = (day: string, hour: number) => unstable_cache(async () => {
  const r = await fetch(FEED, { cache: 'no-store', signal: AbortSignal.timeout(40_000) }); if (!r.ok) throw new Error('feed')
  const j = (await r.json()) as { jobs?: FeedJob[] }; if (!Array.isArray(j.jobs) || !j.jobs.length) throw new Error('feed')
  return freshJobs(j.jobs, day)
}, ['job-feed', FEED, day, String(hour)], { revalidate: 3600 })()

type Made = { added: number; already?: number; no_jobs?: number; over_limit?: number; live: boolean }
/** Works out today's queue and saves what is missing. `only` = the test signup, before the cutover date. */
export async function makeQueue(save: (rows: unknown, none: unknown, people: number) => Promise<Made>, only: number | null, live: boolean): Promise<Made> {
  let groups = groupSignups(await signups()).filter((g) => g.active)
  if (!live) { groups = groups.filter((g) => only != null && g.ids.includes(only)); if (!groups.length) throw new Oops('Choose your own signup as the test first, under Subscribers.', 400, 'cutover') }
  const now = new Date(); let fresh
  try { fresh = await feed(istDate(now), Math.floor(now.getTime() / 3600_000)) } catch { throw new Oops('Jobs feed unavailable, retry. Nothing was generated.', 502, 'feed') }
  const sent = new Map<number, string[]>(); for (const s of await sends(groups.flatMap((g) => g.ids))) sent.set(s.alert_id, [...(sent.get(s.alert_id) ?? []), s.job_id])
  const q = buildQueue(groups, fresh, sent)
  return save(q.rows, q.none, groups.length)
}
export async function recordSent(alert: number, jobs: string[]) {
  // A second tap, or a retry after a lost answer, must not fail or double: one row per signup and job.
  const { error } = await site().from('ns_job_alert_sends').upsert(jobs.map((job_id) => ({ alert_id: alert, job_id, channel: 'crm_manual' })), { onConflict: 'alert_id,job_id', ignoreDuplicates: true })
  if (error) throw new Oops('The send history could not be saved, so this is not marked as sent. Tap Mark sent again.', 502, 'history')
}
export async function subscribers(): Promise<Subscriber[]> {
  const g = groupSignups(await signups()); const s = await sends(g.flatMap((x) => x.ids)); const by = new Map<number, string[]>(); for (const x of s) by.set(x.alert_id, [...(by.get(x.alert_id) ?? []), x.sent_at])
  return g.map((x) => { const t = x.ids.flatMap((i) => by.get(i) ?? []).sort(); return { alert_id: x.alert_id, name: x.name, whatsapp: x.whatsapp, track: x.track, joined: x.joined, signups: x.ids.length, active: x.active, last_sent: t.at(-1) ?? null, digests: new Set(t.map(istDate)).size } })
}
/** Changes every signup row of that number and track. */
export async function setOptedOut(alert: number, out: boolean): Promise<Group> {
  const g = groupSignups(await signups()).find((x) => x.ids.includes(alert)); if (!g) throw new Oops('Subscriber not found. Reload the page.', 404)
  const { data, error } = await site().from('ns_job_alerts').update({ opted_out: out }).eq('whatsapp', g.whatsapp).eq('track', g.track).select('id')
  if (error || !data?.length) throw new Oops(SITE_DOWN, 502)
  return g
}
export const withLinks = <T extends { items: { whatsapp?: string | null; message: string }[] }>(t: T) => ({ ...t, items: t.items.map(({ whatsapp, ...i }) => ({ ...i, link: whatsapp ? waLink(whatsapp, i.message) : null })) })
export const json = (x: unknown) => NextResponse.json(x, { headers: { 'cache-control': 'no-store' } })
export const idOf = (id: string) => { if (!/^[0-9a-f-]{36}$/.test(id)) throw new Oops('Not found.', 404); return id }
