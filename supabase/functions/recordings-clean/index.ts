// NaukriSala CRM: deletes meeting audio and content files that the database has already marked for deletion. It can do nothing else:
// the list comes only from the database (deleted meetings, thrown-away recordings, old recordings), never from the caller.
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('no', { status: 405 })
  let gone = 0
  for (const bucket of ['recordings', 'content']) for (let i = 0; i < 10; i++) {
    const { data, error } = await db.rpc('file_deletes_next', { p_bucket: bucket })
    if (error) return Response.json({ ok: false }, { status: 500 })
    const paths = (data ?? []) as string[]; if (!paths.length) break
    const r = await db.storage.from(bucket).remove(paths)
    if (r.error) return Response.json({ ok: false }, { status: 500 })
    await db.rpc('recording_deletes_done', { p_paths: paths }); gone += paths.length
  }
  return Response.json({ ok: true, gone })
})
