// Private uploads straight from the browser to storage, in 6 MB pieces, so a broken connection continues where it stopped.
import { Upload } from 'tus-js-client'
import { beginUpload, finishUpload } from './content-actions'
import { browserDb } from './browser-supabase'
import { SUPABASE_KEY, SUPABASE_URL } from './env'

const TYPES: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
export const mimeOf = (f: File) => TYPES[f.name.split('.').pop()?.toLowerCase() ?? ''] ?? f.type
/** Problems we can see before sending anything. */
export function fileProblem(f: File, kind: 'video' | 'image' | 'cover'): string | null {
  const m = mimeOf(f)
  if (kind === 'video' ? !/^video\/(mp4|quicktime|webm)$/.test(m) : !/^image\/(jpeg|png|webp)$/.test(m)) return kind === 'video' ? 'Use an MP4, MOV or WebM video.' : 'Use a JPG, PNG or WebP image.'
  if (!f.size) return 'This file is empty.'
  if (kind === 'video' && f.size > 52428800) return `This video is ${(f.size / 1048576).toFixed(0)} MB. The limit is 50 MB. Upload a copy under 50 MB, and put the link to the full-quality file in the box below.`
  if (kind !== 'video' && f.size > 10485760) return `This image is ${(f.size / 1048576).toFixed(0)} MB. The limit is 10 MB.`
  return null
}
type Size = { w: number | null; h: number | null; s: number | null }
function probe(f: File, video: boolean): Promise<Size> {
  return new Promise((res) => {
    const url = URL.createObjectURL(f); const end = (x: Size) => { clearTimeout(t); URL.revokeObjectURL(url); res(x) }; const none = { w: null, h: null, s: null }; const t = setTimeout(() => end(none), 15_000)
    if (video) { const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.onloadedmetadata = () => end({ w: v.videoWidth || null, h: v.videoHeight || null, s: Number.isFinite(v.duration) ? v.duration : null }); v.onerror = () => end(none); v.src = url }
    else { const i = new Image(); i.onload = () => end({ w: i.naturalWidth, h: i.naturalHeight, s: null }); i.onerror = () => end(none); i.src = url }
  })
}
export type Send = { retry: () => void; cancel: () => void }
export type SendState = { pct: number; state: 'sending' | 'failed' | 'done'; message?: string }
/** Uploads one file and reports progress. On failure `retry` continues from the last piece that arrived. */
export function sendFile(item: string, kind: 'video' | 'image' | 'cover', file: File, on: (s: SendState) => void, slot = 1): Send {
  let up: Upload | null = null, stop = false, pct = 0
  const fail = (message: string) => { if (!stop) on({ pct, state: 'failed', message }) }
  const token = async () => (await browserDb().auth.getSession()).data.session?.access_token ?? ''
  const go = async () => {
    on({ pct, state: 'sending' })
    try {
      const size = await probe(file, kind === 'video'); const mime = mimeOf(file)
      const b = await beginUpload(item, kind, file.name, mime, file.size, slot)
      if (!b?.ok) return fail(b?.message ?? 'Could not start. Check your internet.')
      const m = b.data as { id: string; path: string }; const access = await token()
      if (!access) return fail('Your login ended. Open the CRM in a new tab, log in, then tap Try again.')
      const finish = async () => { const d = await finishUpload(m.id, size.w, size.h, size.s, item); if (stop) return; if (d?.ok) on({ pct: 100, state: 'done' }); else fail(d?.message ?? 'Could not finish. Tap Try again.') }
      const whole = async () => { const { error } = await browserDb().storage.from('content').upload(m.path, file, { contentType: mime }); if (error && !/exists|duplicate/i.test(error.message)) return fail('The upload stopped. Check your internet, then tap Try again.'); await finish() }
      up = new Upload(file, {
        endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`, retryDelays: [0, 1500, 4000, 8000], chunkSize: 6 * 1024 * 1024, uploadDataDuringCreation: true, removeFingerprintOnSuccess: true,
        headers: { apikey: SUPABASE_KEY, 'x-upsert': 'false' }, metadata: { bucketName: 'content', objectName: m.path, contentType: mime, cacheControl: '3600' },
        fingerprint: async () => `content-${m.path}`, onBeforeRequest: async (req) => { req.setHeader('authorization', `Bearer ${await token()}`) },
        onProgress: (a, t) => { pct = Math.min(99, Math.round((a / t) * 100)); if (!stop) on({ pct, state: 'sending' }) },
        onSuccess: () => void finish(),
        onError: (e) => {
          const code = 'originalResponse' in e ? e.originalResponse?.getStatus() ?? 0 : 0
          if (code === 409) return void finish() // it had arrived already
          if (code === 413) return fail('This file is too large for the free storage (50 MB).')
          if (code === 401 || code === 403) return fail('You cannot upload here. Reload the page and try again.')
          if (code >= 400 && code < 500 && !stop) return void whole() // piece-by-piece not possible: send it in one go
          fail('The upload stopped. Check your internet, then tap Try again. It continues where it stopped, and your text is safe.')
        },
      })
      const before = await up.findPreviousUploads(); if (before.length) up.resumeFromPreviousUpload(before[0])
      if (!stop) up.start()
    } catch { fail('The upload stopped. Check your internet, then tap Try again.') }
  }
  void go()
  return { retry: () => void go(), cancel: () => { stop = true; void up?.abort(true).catch(() => {}) } }
}
