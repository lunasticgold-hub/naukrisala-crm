import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { authUrl, googleReady, site } from '@/lib/google'
import { getMe } from '@/lib/session'

export async function GET() {
  const me = await getMe()
  if (me.role !== 'admin') return NextResponse.redirect(`${site()}/`)
  if (!googleReady()) return NextResponse.redirect(`${site()}/settings/note-taker?google=setup`)
  const state = randomBytes(16).toString('hex')
  const res = NextResponse.redirect(authUrl(state))
  res.cookies.set('g_state', state, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: 600, path: '/api/google' })
  return res
}
