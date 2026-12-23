import { createClient } from '@supabase/supabase-js'
import { after } from 'next/server'
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/env'
import { runNotes } from '@/lib/notes-run'

export const maxDuration = 300
/** Called once a minute by the database, only while a recording is waiting. The key is new each time and works for 5 minutes. */
export async function POST(req: Request) {
  const key = req.headers.get('x-notes-key') ?? ''
  const { data } = key.length === 48 ? await createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } }).rpc('notes_tick_ok', { p_key: key }) : { data: false }
  if (data !== true) return new Response('Not allowed', { status: 401 })
  after(() => runNotes())
  return new Response('ok', { status: 202 })
}
