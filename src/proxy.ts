import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { isConfigured, SUPABASE_KEY, SUPABASE_URL } from './lib/env'

const PUBLIC = ['/login', '/signup', '/setup', '/forgot-password', '/auth/confirm', '/auth/signout']
const IDLE_MS = (Number(process.env.SESSION_IDLE_HOURS) || 72) * 3600_000

/** Refreshes the login on every request, blocks signed-out visitors, and ends idle sessions. */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (!isConfigured) return NextResponse.rewrite(new URL('/not-configured', request.url))

  let response = NextResponse.next({ request })
  const client = createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  const { data } = await client.auth.getUser()
  const isPublic = PUBLIC.includes(pathname)
  const go = (path: string) => {
    const to = NextResponse.redirect(new URL(path, request.url))
    response.cookies.getAll().forEach((c) => to.cookies.set(c))
    return to
  }

  if (!data.user && pathname.startsWith('/api/job-alerts')) return NextResponse.json({ message: 'Your login ended. Log in again.' }, { status: 401 })
  if (!data.user) return isPublic ? response : go('/login')

  const seen = Number(request.cookies.get('crm_seen')?.value)
  if (seen && Date.now() - seen > IDLE_MS) {
    await client.auth.signOut({ scope: 'local' })
    response.cookies.delete('crm_seen')
    return go('/login?reason=idle')
  }
  if (!seen || Date.now() - seen > 60_000) {
    response.cookies.set('crm_seen', String(Date.now()), { httpOnly: true, sameSite: 'lax', secure: request.nextUrl.protocol === 'https:', path: '/', maxAge: 400 * 86400 })
  }
  return pathname === '/login' || pathname === '/signup' || pathname === '/setup' ? go('/') : response
}

// Website forms post to /api/leads, and the database wakes /api/notes/run, without a login (their keys are checked in the database), and Vercel calls /api/cron/job-alerts with its own secret. The offline page and service worker must load signed out.
export const config = { matcher: ['/((?!_next/static|_next/image|api/leads|api/notes/run|api/cron/job-alerts|sw\\.js|offline\\.html|manifest\\.webmanifest|.*\\.(?:png|svg|ico|webmanifest)$).*)'] }
