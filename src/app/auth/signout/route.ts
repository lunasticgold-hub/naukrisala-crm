import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/lib/supabase'

async function signOut(request: NextRequest) {
  await (await db()).auth.signOut({ scope: 'local' })
  const reason = request.nextUrl.searchParams.get('reason') === 'inactive' ? '?reason=inactive' : ''
  const response = NextResponse.redirect(new URL('/login' + reason, request.url), 303)
  response.cookies.delete('crm_seen')
  return response
}
export { signOut as GET, signOut as POST }
