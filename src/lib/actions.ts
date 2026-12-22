'use server'

import { createClient } from '@supabase/supabase-js'
import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { SUPABASE_KEY, SUPABASE_URL } from './env'
import { parsePhone } from './format'
import { getMe, requireAdmin } from './session'
import { db, serviceDb } from './supabase'
import type { Member, Result, Role } from './types'

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const fail = (message: string, field?: string): Result => ({ ok: false, message, field })
const done = (message: string): Result => ({ ok: true, message })
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Our own database rules carry plain-English messages (P0001, 42501). Anything else stays generic. */
function dbError(e: { code?: string; message: string }): Result {
  if (e.code === 'P0001' || e.code === '42501') return fail(e.message)
  console.error('db error', e.code, e.message)
  return fail('Could not save. Check your internet and try again.')
}

/** 12 random characters without look-alikes, e.g. kx7m-pq4r-w9tn */
function tempPassword() {
  const set = 'abcdefghjkmnpqrstuvwxyz23456789'
  const part = () => Array.from({ length: 4 }, () => set[randomInt(set.length)]).join('')
  return `${part()}-${part()}-${part()}`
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
  const email = text(f, 'email').toLowerCase()
  const password = String(f.get('password') ?? '')
  if (!EMAIL.test(email)) return fail('Enter your full email address.', 'email')
  if (!password) return fail('Enter your password.', 'password')
  const client = await db()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) {
    if (error.code === 'user_banned') return fail('Your login is switched off. Please speak to your Admin.')
    if (error.status === 429) return fail('Too many tries. Wait a minute, then try again.')
    if (error.code === 'invalid_credentials') return fail('Wrong email or password. Try again or tap Forgot password.', 'password')
    console.error('login', error.code, error.message)
    return fail('Could not reach the server. Check your internet and try again.')
  }
  const { data: me } = await client.from('users').select('theme').eq('id', data.user.id).maybeSingle()
  if (me) await setThemeCookie(me.theme)
  redirect('/')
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
  const { error } = await (await db()).auth.updateUser({ password: String(f.get('password')) })
  if (error?.code === 'same_password') return fail('Choose a password you have not used here before.', 'password')
  if (error) {
    console.error('password', error.code, error.message)
    return fail('Could not change the password. Try a longer one, or log in again.', 'password')
  }
  jar.delete('crm_recovery')
  if (me.must_change_password) {
    const { error: e } = await serviceDb().from('users').update({ must_change_password: false }).eq('id', me.id)
    if (e) return dbError(e)
    redirect('/')
  }
  return done('Password changed.')
}

export async function setupFirstAdmin(_: Result, f: FormData): Promise<Result> {
  const expected = process.env.SETUP_CODE ?? ''
  if (expected.length < 12) return fail('Add a SETUP_CODE of 12 or more characters in Vercel, redeploy, then try again.')
  const hash = (s: string) => createHash('sha256').update(s).digest()
  if (!timingSafeEqual(hash(text(f, 'code')), hash(expected))) return fail('That setup code is not right.', 'code')
  const name = text(f, 'full_name')
  const email = text(f, 'email').toLowerCase()
  if (name.length < 2) return fail('Enter your full name.', 'full_name')
  if (!EMAIL.test(email)) return fail('Enter your full email address.', 'email')
  const bad = checkPassword(f)
  if (bad) return bad

  const admin = serviceDb()
  const password = String(f.get('password'))
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) return fail(error.code === 'email_exists' ? 'This email already has a login.' : 'Could not create the login: ' + error.message, 'email')
  const { error: e } = await admin.rpc('create_first_admin', { p_id: data.user.id, p_full_name: name })
  if (e) {
    await admin.auth.admin.deleteUser(data.user.id)
    return dbError(e)
  }
  await (await db()).auth.signInWithPassword({ email, password })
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
  const num = (k: string) => Number(text(f, k) || NaN)
  const targets = { p_calls: num('calls'), p_connects: num('connects'), p_demos: num('demos'), p_tasks: num('tasks') }
  const email = text(f, 'email').toLowerCase()
  const phone = text(f, 'phone') ? parsePhone(text(f, 'phone')) : null
  let error: Result = null
  if (text(f, 'full_name').length < 2) error = fail('Enter their full name.', 'full_name')
  else if (!EMAIL.test(email)) error = fail('Enter their full email address.', 'email')
  else if (text(f, 'phone') && !phone) error = fail('Enter a 10-digit Indian mobile number.', 'phone')
  else if (!['admin', 'manager', 'caller'].includes(role)) error = fail('Choose a role.', 'role')
  else if (role !== 'admin' && !text(f, 'manager_id')) error = fail('Choose who they report to.', 'manager_id')
  else {
    const max = { p_calls: 500, p_connects: 500, p_demos: 100, p_tasks: 200 } as const
    const off = Object.entries(targets).find(([k, v]) => !Number.isInteger(v) || v < 0 || v > max[k as keyof typeof max])
    if (off) error = fail(`Enter a whole number from 0 to ${max[off[0] as keyof typeof max]}.`, off[0].slice(2))
  }
  return { error, email, fields: { p_full_name: text(f, 'full_name'), p_phone: phone, p_role: role, p_manager_id: role === 'admin' ? null : text(f, 'manager_id'), ...targets } }
}

export async function addMember(_: Result, f: FormData): Promise<Result> {
  await requireAdmin()
  const { error: bad, email, fields } = readMember(f)
  if (bad) return bad
  const admin = serviceDb()
  const password = tempPassword()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) return error.code === 'email_exists' ? fail('This email already has a login.', 'email') : fail('Could not create the login: ' + error.message, 'email')
  const { error: e } = await (await db()).rpc('admin_add_user', { p_id: data.user.id, ...fields })
  if (e) {
    await admin.auth.admin.deleteUser(data.user.id)
    return dbError(e)
  }
  revalidatePath('/', 'layout')
  return { ok: true, message: `${fields.p_full_name} added.`, secret: { title: `${fields.p_full_name} is added`, logins: [{ name: fields.p_full_name, email, password }] } }
}

export async function editMember(_: Result, f: FormData): Promise<Result> {
  await requireAdmin()
  const id = text(f, 'id')
  const { error: bad, email, fields } = readMember(f)
  if (bad) return bad
  const client = await db()
  const { data: now } = await client.from('users').select('email').eq('id', id).maybeSingle()
  if (!now) return fail('Team member not found.')
  const admin = serviceDb()
  const newEmail = email !== now.email
  if (newEmail) {
    const { error } = await admin.auth.admin.updateUserById(id, { email, email_confirm: true })
    if (error) return error.code === 'email_exists' ? fail('This email already has a login.', 'email') : fail('Could not change the email: ' + error.message, 'email')
  }
  const { error } = await client.rpc('admin_update_user', { p_id: id, ...fields })
  if (error) {
    if (newEmail) await admin.auth.admin.updateUserById(id, { email: now.email, email_confirm: true })
    return dbError(error)
  }
  revalidatePath('/', 'layout')
  return done('Changes saved.')
}

export async function setMemberActive(id: string, active: boolean): Promise<Result> {
  await requireAdmin()
  const { error } = await (await db()).rpc('admin_set_active', { p_id: id, p_active: active })
  if (error) return dbError(error)
  // The database already blocks a deactivated person. This also stops new logins.
  const { error: e } = await serviceDb().auth.admin.updateUserById(id, { ban_duration: active ? 'none' : '876000h' })
  revalidatePath('/', 'layout')
  if (e && active) return fail('They are active again, but the login is still off. Tap Reactivate once more.')
  return done(active ? 'Login switched on.' : 'Login switched off. Their history is kept.')
}

export async function resetMemberPassword(id: string): Promise<Result> {
  await requireAdmin()
  const client = await db()
  const { error } = await client.rpc('admin_mark_password_reset', { p_id: id })
  if (error) return dbError(error)
  const password = tempPassword()
  const { data, error: e } = await serviceDb().auth.admin.updateUserById(id, { password })
  if (e) return fail('Could not reset the password. Try again.')
  const { data: m } = await client.from('users').select('full_name').eq('id', id).single()
  revalidatePath('/', 'layout')
  return { ok: true, message: 'New password ready.', secret: { title: 'New temporary password', logins: [{ name: m?.full_name ?? '', email: data.user.email ?? '', password }] } }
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
  const admin = serviceDb()
  const made: string[] = []
  const logins = []
  for (const s of SAMPLES) {
    const password = tempPassword()
    const { data, error } = await admin.auth.admin.createUser({ email: s.email, password, email_confirm: true })
    const { error: e } = error ? { error } : await client.rpc('admin_add_user', {
      p_id: data.user.id, p_full_name: s.name, p_phone: null, p_role: s.role, p_manager_id: s.role === 'manager' ? me.id : made[0],
      p_calls: 40, p_connects: 15, p_demos: 3, p_tasks: 10, p_sample: true,
    })
    if (e) {
      if (data?.user) await admin.auth.admin.deleteUser(data.user.id)
      for (const id of made.reverse()) await admin.auth.admin.deleteUser(id)
      return fail('Could not add sample users: ' + e.message)
    }
    made.push(data.user!.id)
    logins.push({ name: s.name, email: s.email, password })
  }
  revalidatePath('/', 'layout')
  return { ok: true, message: 'Sample users added.', secret: { title: 'Sample logins for testing', logins } }
}

export async function clearSampleData(): Promise<Result> {
  await requireAdmin()
  const { data } = await (await db()).from('users').select('id, role, manager_id, is_sample').returns<Pick<Member, 'id' | 'role' | 'manager_id' | 'is_sample'>[]>()
  const samples = (data ?? []).filter((u) => u.is_sample)
  const ids = new Set(samples.map((u) => u.id))
  if (data?.some((u) => !u.is_sample && u.manager_id && ids.has(u.manager_id))) return fail('A real team member reports to the Sample Manager. Change who they report to first.')
  const admin = serviceDb()
  for (const u of samples.sort((a, b) => a.role.localeCompare(b.role))) {
    const { error } = await admin.auth.admin.deleteUser(u.id)
    if (error) return fail('Could not remove all sample users. Try again.')
  }
  revalidatePath('/', 'layout')
  return done(samples.length ? 'Sample data cleared.' : 'There is no sample data.')
}
