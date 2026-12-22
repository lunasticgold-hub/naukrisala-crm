import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/lib/supabase'

/** Lands here from the password-reset email. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  const client = await db()
  const code = q.get('code')
  const token = q.get('token_hash')
  const { error } = code
    ? await client.auth.exchangeCodeForSession(code)
    : token
      ? await client.auth.verifyOtp({ type: 'recovery', token_hash: token })
      : { error: new Error('missing') }
  const response = NextResponse.redirect(new URL(error ? '/login?reason=link' : '/change-password', request.url))
  if (!error) response.cookies.set('crm_recovery', '1', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 900 })
  return response
}
