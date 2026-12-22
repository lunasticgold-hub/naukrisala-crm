import type { WorkingHours } from './types'

const IST = 'Asia/Kolkata'
const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(d)

/** 22 Dec, 4:30 PM (always India time) */
export function dateTime(value: string | Date) {
  const d = new Date(value)
  const sameYear = day(d).slice(0, 4) === day(new Date()).slice(0, 4)
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: IST, day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(d)
  const time = new Intl.DateTimeFormat('en-US', { timeZone: IST, hour: 'numeric', minute: '2-digit' }).format(d).replace(/\u202f/g, ' ')
  return `${date}, ${time}`
}

export const longDate = (d = new Date()) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: IST, weekday: 'long', day: 'numeric', month: 'long' }).format(d)

export function lastSeen(value: string | null) {
  if (!value) return 'Not logged in yet'
  const min = Math.floor((Date.now() - new Date(value).getTime()) / 60000)
  if (min < 10) return 'Active now'
  if (min < 60) return `${min} min ago`
  if (min < 24 * 60) return `${Math.floor(min / 60)} hr${min < 120 ? '' : 's'} ago`
  return dateTime(value)
}

export const isToday = (value: string | null) => Boolean(value) && day(new Date(value!)) === day(new Date())

export function istNow() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: IST, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  )
  return { hour: Number(parts.hour), time: `${parts.hour}:${parts.minute}`, weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday) + 1 }
}

export function isOpen(w: WorkingHours) {
  const now = istNow()
  return w.days.includes(now.weekday) && now.time >= w.start && now.time < w.end
}

export function clock(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** Daily targets: blank means no target. */
export function targetsText(u: { daily_call_target: number | null; daily_connect_target: number | null; daily_demo_target: number | null; daily_task_target: number | null }) {
  const parts = [[u.daily_call_target, 'calls'], [u.daily_connect_target, 'connects'], [u.daily_demo_target, 'demos'], [u.daily_task_target, 'tasks']]
    .filter(([n]) => n !== null).map(([n, l]) => `${n} ${l}`)
  return parts.length ? parts.join(', ') : 'No targets set'
}

/** Login IDs are stored as name@login.naukrisala-crm.in. People only ever see and type the name part. */
export const LOGIN_DOMAIN = '@login.naukrisala-crm.in'
export const showLogin = (email: string) => (email.endsWith(LOGIN_DOMAIN) ? email.slice(0, -LOGIN_DOMAIN.length) : email)
export const toLoginEmail = (v: string) => (v.includes('@') ? v : v + LOGIN_DOMAIN)

export const showPhone = (p: string) => p.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2')

/** Accepts 9876543210, 09876543210, 91…, +91… and returns +91XXXXXXXXXX, or null if it is not an Indian mobile. */
export function parsePhone(raw: string) {
  const digits = raw.replace(/[\s()-]/g, '').replace(/^(\+?91(?=\d{10}$)|0(?=\d{10}$))/, '')
  return /^[6-9]\d{9}$/.test(digits) ? '+91' + digits : null
}
