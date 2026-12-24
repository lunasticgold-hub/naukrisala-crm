import { createClient } from '@supabase/supabase-js'
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/env'
import { googleReady, sealedEvents } from '@/lib/google'

/** Called every 3 minutes by the database while the note taker is on. Reads the next 24 hours of the Admin's calendar and hands the
    Google Meet events back. The key is new each time and works for 5 minutes. */
export async function POST(req: Request) {
  const key = req.headers.get('x-notes-key') ?? ''
  const c = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })
  const { data: g } = key.length === 48 && googleReady() ? await c.rpc('google_sealed_for_notes', { p_key: key }) : { data: null }
  if (!g) return new Response('Not allowed', { status: 401 })
  const to = new Date(Date.now() + 24 * 3600e3); let events: unknown[] = [], problem: string | null = null
  try { events = (await sealedEvents(g.enc, to)).filter((e) => e.platform === 'google_meet').map((e) => ({ id: e.id, title: e.title, start: e.start, end: e.end, link: e.link, series: e.series, attendees: e.attendees })) }
  catch (e) { problem = (e as Error).message.slice(0, 200) }
  const { error } = await c.rpc('note_bot_calendar', { p_key: key, p_events: events, p_to: to.toISOString(), p_error: problem })
  if (error) console.error('note calendar', error.code) // never event names or links
  return new Response('ok', { status: error ? 500 : 200 })
}
