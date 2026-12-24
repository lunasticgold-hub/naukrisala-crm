'use server'

import { createClient } from '@supabase/supabase-js'
import { randomInt } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { SUPABASE_KEY, SUPABASE_URL } from './env'
import { LOGIN_DOMAIN, parsePhone, showLogin, toLoginEmail } from './format'
import { getMe, requireAdmin } from './session'
import { db } from './supabase'
import type { Result, Role } from './types'

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const fail = (message: string, field?: string): Result => ({ ok: false, message, field })
const done = (message: string): Result => ({ ok: true, message })
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME = /^[a-z0-9][a-z0-9._-]{1,30}$/
/** A free username for someone without an email: first name, then name2, name3... */
async function freeUsername(name: string, wanted?: string) {
  const base = (wanted || name.split(/\s+/)[0]).toLowerCase().normalize('NFKD').replace(/[^a-z0-9._-]+/g, '').slice(0, 24) || 'user'
  const { data } = await (await db()).from('users').select('email').like('email', `${base}%${LOGIN_DOMAIN}`)
  const taken = new Set((data ?? []).map((u) => u.email))
  if (wanted) return taken.has(base + LOGIN_DOMAIN) ? null : base + LOGIN_DOMAIN
  for (let i = 1; ; i++) { const e = (i === 1 ? base : base + i) + LOGIN_DOMAIN; if (!taken.has(e)) return e }
}

/** Our own database rules carry plain-English messages (P0001, 42501). Anything else stays generic. */
function dbError(e: { code?: string; message: string; hint?: string }): Result {
  if (e.code === 'P0001' || e.code === '42501') return fail(e.message, e.hint || undefined)
  console.error('db error', e.code, e.message)
  return fail('Could not save. Check your internet and try again.')
}

/** 12 random characters without look-alikes, e.g. kx7m-pq4r-w9tn */
function tempPassword() {
  const set = 'abcdefghjkmnpqrstuvwxyz23456789'
  const part = () => Array.from({ length: 4 }, () => set[randomInt(set.length)]).join('')
  return `${part()}-${part()}-${part()}`
}

/** Optional password typed by the Admin for someone else. Blank = make one automatically. */
function chosenPassword(f: FormData): { password?: string; error: Result } {
  const p = String(f.get('new_password') ?? '')
  if (!p) return { error: null }
  if (p.length < 8) return { error: fail('Use at least 8 characters.', 'new_password') }
  if (!/[a-z]/i.test(p) || !/\d/.test(p)) return { error: fail('Use at least one letter and one number.', 'new_password') }
  return { password: p, error: null }
}

function checkPassword(f: FormData): Result {
  const p = String(f.get('password') ?? '')
  if (p.length < 8) return fail('Use at least 8 characters.', 'password')
  if (!/[a-z]/i.test(p) || !/\d/.test(p)) return fail('Use at least one letter and one number.', 'password')
  if (p !== f.get('confirm')) return fail('The two passwords do not match.', 'confirm')
  return null
}

async function setThemeCookie(theme: string) {
  ;(await cookies()).set('crm_theme', theme, { path: '/', sameSite: 'lax', maxAge: 400 * 86400 })
}

/* ---------- login ---------- */

export async function login(_: Result, f: FormData): Promise<Result> {
  const email = toLoginEmail(text(f, 'email').toLowerCase())
  const password = String(f.get('password') ?? '')
  if (!EMAIL.test(email)) return fail('Enter your email or username.', 'email')
  if (!password) return fail('Enter your password.', 'password')
  const client = await db()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) {
    if (error.code === 'user_banned') return fail('Your login is switched off. Please speak to your Admin.')
    if (error.status === 429) return fail('Too many tries. Wait a minute, then try again.')
    if (error.code === 'invalid_credentials') return fail('Wrong username or password. Try again, or ask your Admin.', 'password')
    console.error('login', error.code, error.message)
    return fail('Could not reach the server. Check your internet and try again.')
  }
  const { data: me } = await client.from('users').select('theme').eq('id', data.user.id).maybeSingle()
  if (me) await setThemeCookie(me.theme)
  redirect('/')
}

/** Anyone may create an account. It has no access until Admin adds the person to a department. */
export async function signup(_: Result, f: FormData): Promise<Result> {
  if (text(f, 'website')) return fail('Could not create the account. Please try again.')     // hidden field: only bots fill it
  if (text(f, 'full_name').length < 2) return fail('Enter your full name.', 'full_name')
  if (!text(f, 'email')) return fail('Choose a username, or enter your email.', 'email')
  if (text(f, 'phone') && !parsePhone(text(f, 'phone'))) return fail('Enter a 10-digit Indian mobile number.', 'phone')
  const bad = checkPassword(f)
  if (bad) return bad
  const client = await db(), password = String(f.get('password'))
  const { data: email, error } = await client.rpc('signup', { p_name: text(f, 'full_name'), p_login: text(f, 'email'), p_password: password, p_phone: text(f, 'phone'), p_about: text(f, 'about') })
  if (error) return dbError(error)
  const { error: e } = await client.auth.signInWithPassword({ email, password })
  redirect(e ? '/login' : '/welcome')
}
export async function setSignupOpen(open: boolean): Promise<Result> {
  await requireAdmin()
  const { error } = await (await db()).rpc('admin_signup_open', { p_open: open })
  if (error) return dbError(error)
  revalidatePath('/', 'layout'); return done(open ? 'Anyone can create an account.' : 'New accounts are closed.')
}
export async function approveSignup(id: string, department: string, manager: string): Promise<Result> {
  await requireAdmin()
  const { error } = await (await db()).rpc('admin_signup_approve', { p_id: id, p_department: department, p_manager: manager })
  if (error) return dbError(error)
  revalidatePath('/', 'layout'); return done('Added to the team. They can start now.')
}
export async function declineSignup(id: string): Promise<Result> {
  await requireAdmin()
  const { error } = await (await db()).rpc('admin_signup_decline', { p_id: id })
  if (error) return dbError(error)
  revalidatePath('/', 'layout'); return done('Declined. The account is deleted.')
}

export async function forgotPassword(_: Result, f: FormData): Promise<Result> {
  const email = text(f, 'email').toLowerCase()
  if (!EMAIL.test(email)) return fail('Enter your full email address.', 'email')
  const site = process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : 'http://localhost:3000')
  const { error } = await (await db()).auth.resetPasswordForEmail(email, { redirectTo: site.replace(/\/$/, '') + '/auth/confirm' })
  if (error?.status === 429) return fail('Too many tries. Wait a few minutes, then try again.')
  if (error) console.error('reset email', error.code, error.message)
  return done('If this email has a login, a reset link is on its way. Check spam too.')
}

export async function changePassword(_: Result, f: FormData): Promise<Result> {
  const me = await getMe()
  const jar = await cookies()
  if (!me.must_change_password && !jar.get('crm_recovery')) {
    const probe = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    const { error } = await probe.auth.signInWithPassword({ email: me.email, password: String(f.get('current') ?? '') })
    if (error) return fail('Your current password is not right.', 'current')
    await probe.auth.signOut({ scope: 'local' })
  }
  const bad = checkPassword(f)
  if (bad) return bad
  const { error } = await (await db()).rpc('change_my_password', { p_password: String(f.get('password')) })
  if (error) return dbError(error)
  jar.delete('crm_recovery')
  if (me.must_change_password) redirect('/')
  return done('Password changed.')
}

export async function setupFirstAdmin(_: Result, f: FormData): Promise<Result> {
  const name = text(f, 'full_name')
  const email = text(f, 'email').toLowerCase()
  if (!text(f, 'code')) return fail('Enter the setup code.', 'code')
  if (name.length < 2) return fail('Enter your full name.', 'full_name')
  if (!EMAIL.test(email)) return fail('Enter your full email address.', 'email')
  const bad = checkPassword(f)
  if (bad) return bad
  const client = await db()
  const password = String(f.get('password'))
  const { error } = await client.rpc('claim_first_admin', { p_code: text(f, 'code'), p_full_name: name, p_email: email, p_password: password })
  if (error) return dbError(error)
  await client.auth.signInWithPassword({ email, password })
  redirect('/')
}

/* ---------- own profile ---------- */

export async function saveProfile(_: Result, f: FormData): Promise<Result> {
  const me = await getMe()
  const full_name = text(f, 'full_name')
  if (full_name.length < 2) return fail('Enter your full name.', 'full_name')
  const phone = text(f, 'phone') ? parsePhone(text(f, 'phone')) : null
  if (text(f, 'phone') && !phone) return fail('Enter a 10-digit Indian mobile number.', 'phone')
  const { error } = await (await db()).from('users').update({ full_name, phone }).eq('id', me.id)
  if (error) return dbError(error)
  revalidatePath('/', 'layout')
  return done('Profile saved.')
}

export async function setTheme(theme: 'light' | 'dark') {
  const me = await getMe()
  await setThemeCookie(theme)
  await (await db()).from('users').update({ theme }).eq('id', me.id)
}

/* ---------- admin: team members ---------- */

function readMember(f: FormData) {
  const role = text(f, 'role') as Role
  const num = (k: string) => (text(f, k) === '' ? null : Number(text(f, k)))
  const targets = { p_calls: num('calls'), p_connects: num('connects'), p_demos: num('demos'), p_tasks: num('tasks') }
  const email = text(f, 'email').toLowerCase()
  const phone = text(f, 'phone') ? parsePhone(text(f, 'phone')) : null
  let error: Result = null
  if (text(f, 'full_name').length < 2) error = fail('Enter their full name.', 'full_name')
  else if (email && !EMAIL.test(email) && !USERNAME.test(email)) error = fail('Enter an email, or a simple username like tanisha (letters and numbers).', 'email')
  else if (text(f, 'phone') && !phone) error = fail('Enter a 10-digit Indian mobile number.', 'phone')
  else if (!['admin', 'manager', 'caller'].includes(role)) error = fail('Choose a role.', 'role')
  else if (role !== 'admin' && !text(f, 'manager_id')) error = fail('Choose who they report to.', 'manager_id')
  else {
    const max = { p_calls: 500, p_connects: 500, p_demos: 100, p_tasks: 200 } as const
    const off = Object.entries(targets).find(([k, v]) => v !== null && (!Number.isInteger(v) || v < 0 || v > max[k as keyof typeof max]))
    if (off) error = fail(`Enter a whole number from 0 to ${max[off[0] as keyof typeof max]}.`, off[0].slice(2))
  }
  return { error, email, fields: { p_full_name: text(f, 'full_name'), p_phone: phone, p_role: role, p_manager_id: role === 'admin' ? null : text(f, 'manager_id'), ...targets } }
}

export async function addMember(_: Result, f: FormData): Promise<Result> {
  await requireAdmin()
  const { error: bad, email: given, fields } = readMember(f)
  if (bad) return bad
  const chosen = chosenPassword(f)
  if (chosen.error) return chosen.error
  const email = given.includes('@') ? given : await freeUsername(fields.p_full_name, given || undefined)
  if (!email) return fail(`The username ${given} is taken. Try another.`, 'email')
  const password = chosen.password ?? tempPassword()
  const client = await db()
  const { data: id, error } = await client.rpc('admin_add_user', { p_email: email, p_password: password, ...fields })
  if (error) return dbError(error)
  if (chosen.password) await client.rpc('admin_set_must_change', { p_id: id, p_must: false })
  revalidatePath('/', 'layout')
  return { ok: true, message: `${fields.p_full_name} added. Username: ${showLogin(email)}`, secret: { title: `${fields.p_full_name} is added`, keep: Boolean(chosen.password), logins: [{ name: fields.p_full_name, email, password }] } }
}

export async function editMember(_: Result, f: FormData): Promise<Result> {
  await requireAdmin()
  const { error: bad, email: given, fields } = readMember(f)
  if (bad) return bad
  const client = await db()
  const id = text(f, 'id')
  const { data: now } = await client.from('users').select('email').eq('id', id).maybeSingle()
  if (!now) return fail('Team member not found.')
  const email = given.includes('@') ? given : given && toLoginEmail(given) === now.email ? now.email : await freeUsername(fields.p_full_name, given || undefined)
  if (!email) return fail(`The username ${given} is taken. Try another.`, 'email')
  const { error } = await client.rpc('admin_update_user', { p_id: id, p_email: email, ...fields })
  if (error) return dbError(error)
  revalidatePath('/', 'layout')
  return done(email === now.email ? 'Changes saved.' : `Changes saved. Login is now: ${showLogin(email)}`)
}

export async function setMemberActive(id: string, active: boolean): Promise<Result> {
  await requireAdmin()
  const { error } = await (await db()).rpc('admin_set_active', { p_id: id, p_active: active })
  if (error) return dbError(error)
  revalidatePath('/', 'layout')
  return done(active ? 'Login switched on.' : 'Login switched off. Their history is kept.')
}

export async function allowJobAlerts(id: string, on: boolean): Promise<Result> {
  await requireAdmin()
  const { error } = await (await db()).rpc('job_alerts_allow', { p_user: id, p_on: on })
  if (error) return dbError(error)
  revalidatePath('/', 'layout')
  return done(on ? 'Can send job alerts now.' : 'Job Alerts is closed for this person.')
}

export async function resetMemberPassword(id: string, typed = ''): Promise<Result> {
  await requireAdmin()
  const client = await db()
  const f = new FormData()
  f.set('new_password', typed)
  const chosen = chosenPassword(f)
  if (chosen.error) return chosen.error
  const password = chosen.password ?? tempPassword()
  const { error } = await client.rpc('admin_reset_password', { p_id: id, p_password: password })
  if (error) return dbError(error)
  if (chosen.password) await client.rpc('admin_set_must_change', { p_id: id, p_must: false })
  const { data: m } = await client.from('users').select('full_name, email').eq('id', id).single()
  revalidatePath('/', 'layout')
  return { ok: true, message: 'New password ready.', secret: { title: chosen.password ? 'New password set' : 'New temporary password', keep: Boolean(chosen.password), logins: [{ name: m?.full_name ?? '', email: m?.email ?? '', password }] } }
}

/* ---------- admin: settings ---------- */

export async function saveWorkingHours(_: Result, f: FormData): Promise<Result> {
  await requireAdmin()
  const start = text(f, 'start'), end = text(f, 'end')
  const days = [...new Set(f.getAll('days').map(Number))].filter((d) => d >= 1 && d <= 7).sort()
  const ok = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
  if (!ok(start) || !ok(end) || start >= end) return fail('Closing time must be after opening time.', 'end')
  if (!days.length) return fail('Choose at least one working day.', 'days')
  const { error } = await (await db()).from('app_settings').update({ value: { start, end, days } }).eq('key', 'working_hours')
  if (error) return dbError(error)
  revalidatePath('/', 'layout')
  return done('Working hours saved.')
}

const SAMPLES: { name: string; email: string; role: Role }[] = [
  { name: 'Sample Manager', email: 'sample.manager@sample.naukrisala.in', role: 'manager' },
  { name: 'Sample Caller One', email: 'sample.caller1@sample.naukrisala.in', role: 'caller' },
  { name: 'Sample Caller Two', email: 'sample.caller2@sample.naukrisala.in', role: 'caller' },
]

export async function addSampleData(): Promise<Result> {
  const me = await requireAdmin()
  const client = await db()
  const { count } = await client.from('users').select('id', { count: 'exact', head: true }).eq('is_sample', true)
  if (count) return fail('Sample users are already there. Clear them first.')
  const made: string[] = []
  const logins = []
  for (const s of SAMPLES) {
    const password = tempPassword()
    const { data, error } = await client.rpc('admin_add_user', {
      p_email: s.email, p_password: password, p_full_name: s.name, p_phone: null, p_role: s.role, p_manager_id: s.role === 'manager' ? me.id : made[0],
      p_calls: 40, p_connects: 15, p_demos: 3, p_tasks: 10, p_sample: true,
    })
    if (error) {
      await client.rpc('admin_remove_samples')
      return fail('Could not add sample users: ' + error.message)
    }
    made.push(data as string)
    logins.push({ name: s.name, email: s.email, password })
  }
  revalidatePath('/', 'layout')
  return { ok: true, message: 'Sample users added.', secret: { title: 'Sample logins for testing', logins } }
}

export async function clearSampleData(): Promise<Result> {
  await requireAdmin()
  const { data, error } = await (await db()).rpc('admin_remove_samples')
  if (error) return dbError(error)
  revalidatePath('/', 'layout')
  return done(data ? 'Sample data cleared.' : 'There is no sample data.')
}
