import 'server-only'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { db } from './supabase'

// Google Calendar (read) + Gmail (send) for the Admin's own account. Free Google API quotas.
// The refresh token is encrypted here (AES-256-GCM with a key derived from GOOGLE_CLIENT_SECRET, which only this server has)
// before it is stored, so the database alone cannot use it.
export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.send']
export const googleReady = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
export const site = () => (process.env.SITE_URL ?? 'https://naukrisala-crm.vercel.app').replace(/\/$/, '')
const key = () => createHash('sha256').update(`naukrisala-google:${process.env.GOOGLE_CLIENT_SECRET}`).digest()
export const seal = (t: string) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv); const ct = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64') }
const open = (b64: string) => { const b = Buffer.from(b64, 'base64'), d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8') }

/** From Schedule only the calendar is asked for. Gmail is asked for only on the Note taker page. */
export function authUrl(state: string, calendarOnly = false) {
  const q = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: `${site()}/api/google/callback`, response_type: 'code', scope: SCOPES.filter((s) => !calendarOnly || !s.includes('gmail')).join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}
export async function exchange(code: string) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: `${site()}/api/google/callback`, grant_type: 'authorization_code' }) })
  const b = await r.json()
  if (!r.ok || !b.refresh_token) throw new Error(b.error_description || b.error || 'Google did not return a sign-in token. Try again.')
  const me = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${b.access_token}` } }).then((x) => x.json())
  return { email: String(me.email ?? ''), scopes: String(b.scope ?? ''), sealed: seal(b.refresh_token) }
}
async function accessToken() {
  const { data } = await (await db()).rpc('google_get')
  const g = data as { enc: string; email: string; scopes: string } | null
  if (!g) throw new Error('Google is not connected. Connect it in Settings → Note taker.')
  return { token: await refresh(open(g.enc)), email: g.email, scopes: g.scopes }
}
async function refresh(token: string) {
  const r = await fetch(process.env.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, refresh_token: token, grant_type: 'refresh_token' }) })
  const b = await r.json()
  if (!r.ok) throw new Error(b.error === 'invalid_grant' ? 'Google access expired or was removed. Connect Google again in Settings → Note taker.' : `Google: ${b.error}`)
  return String(b.access_token)
}

export type CalEvent = { id: string; series?: string | null; title: string; start: string; end: string; link: string | null; platform: string; attendees: string[]; organiser: boolean }
export async function upcomingEvents(days = 7): Promise<CalEvent[]> {
  const { token } = await accessToken()
  return readEvents(token, new Date(Date.now() + days * 864e5))
}
/** The same, for the note taker's calendar check: nobody is signed in, so the encrypted token is handed in. */
export async function sealedEvents(enc: string, to: Date) { return readEvents(await refresh(open(enc)), to) }
async function readEvents(token: string, to: Date): Promise<CalEvent[]> {
  const q = new URLSearchParams({ timeMin: new Date(Date.now() - 3600e3).toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '50' })
  const r = await fetch(`${process.env.GOOGLE_API_URL ?? 'https://www.googleapis.com'}/calendar/v3/calendars/primary/events?${q}`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' })
  const b = await r.json()
  if (!r.ok) throw new Error(`Google Calendar: ${b?.error?.message ?? r.status}`)
  type GEvent = { id: string; recurringEventId?: string; status?: string; summary?: string; start?: { dateTime?: string }; end?: { dateTime?: string }; hangoutLink?: string; location?: string; description?: string
    conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] }; attendees?: { email: string; self?: boolean; responseStatus?: string }[]; organizer?: { self?: boolean } }
  return ((b.items ?? []) as GEvent[]).filter((e) => e.status !== 'cancelled' && e.start?.dateTime && !e.attendees?.some((a) => a.self && a.responseStatus === 'declined')).map((e) => {
    const link = e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri ?? (`${e.location ?? ''} ${e.description ?? ''}`.match(/https:\/\/[^\s"<>]*(zoom\.us|teams\.microsoft|teams\.live|meet\.google|sslip\.io|meet\.jit)[^\s"<>]*/i)?.[0] ?? null)
    return { id: e.id, series: e.recurringEventId ?? null, title: e.summary ?? '(no title)', start: e.start!.dateTime!, end: e.end?.dateTime ?? e.start!.dateTime!, link,
      platform: !link ? 'in_person' : /meet\.google/.test(link) ? 'google_meet' : /zoom\./.test(link) ? 'zoom' : /teams\./.test(link) ? 'teams' : /sslip\.io|jit/.test(link) ? 'jitsi' : 'other',
      attendees: (e.attendees ?? []).filter((a) => !a.self).map((a) => a.email.toLowerCase()), organiser: Boolean(e.organizer?.self) }
  })
}

const b64url = (s: string) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const encWord = (s: string) => `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`
/** Sends one plain-text + HTML email from the Admin's Gmail. Free Gmail limit is about 500 recipients a day. */
export async function sendGmail(to: string, subject: string, text: string, html: string) {
  const { token, email } = await accessToken()
  const boundary = `ns${randomBytes(8).toString('hex')}`
  const mime = [`From: ${email}`, `To: ${to}`, `Subject: ${encWord(subject)}`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', Buffer.from(text).toString('base64'),
    `--${boundary}`, 'Content-Type: text/html; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', Buffer.from(html).toString('base64'), `--${boundary}--`].join('\r\n')
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ raw: b64url(mime) }) })
  if (!r.ok) { const b = await r.json().catch(() => ({})); throw new Error(r.status === 429 ? 'Gmail daily sending limit reached. Try again tomorrow.' : `Gmail: ${b?.error?.message ?? r.status}`) }
  return email
}

/** Founder-call booking: anyone in the team may book, so the token comes encrypted (only this server can open it). Null when Google is not connected. */
async function bookingToken() {
  if (!googleReady()) return null
  const { data } = await (await db()).rpc('google_sealed_for_booking')
  const g = data as { enc: string; scopes: string; email: string } | null
  if (!g) return null
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, refresh_token: open(g.enc), grant_type: 'refresh_token' }) })
    const b = await r.json()
    return r.ok ? { token: String(b.access_token), scopes: g.scopes, email: g.email } : null
  } catch { return null }
}
/** Busy times on the Admin's Google Calendar (any event, team meeting or Calendly booking). Null = could not check. */
export async function founderBusy(from: Date, to: Date): Promise<{ start: string; end: string }[] | null> {
  const t = await bookingToken()
  if (!t) return null
  const r = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', { method: 'POST', headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), timeZone: 'Asia/Kolkata', items: [{ id: 'primary' }] }), cache: 'no-store' })
  if (!r.ok) return null
  const b = await r.json()
  return (b.calendars?.primary?.busy ?? []) as { start: string; end: string }[]
}
/** Creates the Calendar event with a Google Meet link. Needs the "calendar.events" permission (reconnect Google once if it was connected before). */
export async function createCallEvent(p: { id: string; title: string; description: string; start: string; end: string; attendee?: string | null }): Promise<{ eventId: string; link: string | null } | null> {
  const t = await bookingToken()
  if (!t || !t.scopes.includes('calendar.events')) return null
  const r = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all', { method: 'POST',
    headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ summary: p.title, description: p.description, start: { dateTime: p.start, timeZone: 'Asia/Kolkata' }, end: { dateTime: p.end, timeZone: 'Asia/Kolkata' },
      attendees: p.attendee ? [{ email: p.attendee }] : [], reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }] },
      conferenceData: { createRequest: { requestId: `ns-${p.id}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } } }) })
  if (!r.ok) return null
  const e = await r.json()
  return { eventId: String(e.id), link: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((x: { entryPointType: string; uri: string }) => x.entryPointType === 'video')?.uri ?? null }
}
export async function moveCallEvent(eventId: string, start: string, end: string) {
  const t = await bookingToken(); if (!t) return
  await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'PATCH',
    headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ start: { dateTime: start, timeZone: 'Asia/Kolkata' }, end: { dateTime: end, timeZone: 'Asia/Kolkata' } }) }).catch(() => null)
}
export async function deleteCallEvent(eventId: string) {
  const t = await bookingToken(); if (!t) return
  await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'DELETE', headers: { authorization: `Bearer ${t.token}` } }).catch(() => null)
}
