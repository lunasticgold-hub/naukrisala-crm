import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { exchange, googleProof, site } from '@/lib/google'
import { getMe } from '@/lib/session'
import { db } from '@/lib/supabase'

export async function GET(req: Request) {
  const me = await getMe()
  const u = new URL(req.url)
  const to = (await cookies()).get('g_back')?.value === '/schedule' ? '/schedule' : '/settings/note-taker'
  const back = (msg: string) => NextResponse.redirect(`${site()}${to}?google=${encodeURIComponent(msg)}`)
  if (me.role !== 'admin') return NextResponse.redirect(`${site()}/`)
  if (u.searchParams.get('error')) return back('cancelled')
  const state = (await cookies()).get('g_state')?.value
  if (!state || state !== u.searchParams.get('state')) return back('expired')
  try {
    const g = await exchange(u.searchParams.get('code') ?? '')
    if (!g.scopes.includes('calendar.events') || !g.scopes.includes('calendar.readonly')) return back('no_calendar')
    const { error } = await (await db()).rpc('google_save', { p_email: g.email, p_scopes: g.scopes, p_enc: g.sealed, p_proof: googleProof() })
    if (error) return back('failed')
    return back('connected')
  } catch { return back('failed') }
}
