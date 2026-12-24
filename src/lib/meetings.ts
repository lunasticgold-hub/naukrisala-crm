export type Seg = { speaker: string; start: number; end?: number; text: string; confidence?: number; edited?: boolean }
export type Meeting = {
  id: string; title: string; platform: string; link: string | null; starts_at: string | null; ends_at: string | null; organiser_id: string | null
  status: string; bot_status: string; visibility: string; series_key: string | null; is_external: boolean; lead_id: string | null
  recording_url: string | null; partial_at: string | null; discarded_at: string | null; created_at: string
}
export type Attendee = { id: number; meeting_id: string; user_id: string | null; display_name: string; email: string | null; is_external: boolean }
export type Notes = { meeting_id: string; summary: string | null; decisions: string[]; discussion: string[]; open_questions: string[]; transcript: Seg[]; versions: unknown[]; edited_at: string | null }
export type NoteTaker = { paused: boolean; provider_connected: boolean; join_organised: boolean; join_invited: boolean; external_off: boolean; manager_send: boolean; manager_remove: boolean
  retention_days: number; proposed_in_email: 'omit' | 'label'; send_from: string; bot_name: string; bot_email: string; vocabulary: string[]; removed_series: string[] }

export const BOT: Record<string, { label: string; cls: string; live?: boolean }> = {
  will_join: { label: 'Will join', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' },
  joining: { label: 'Joining…', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200', live: true },
  waiting_admit: { label: 'In the lobby: admit it', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200', live: true },
  recording: { label: 'Listening now', cls: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200', live: true },
  left: { label: 'Meeting over', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  removed: { label: 'Note taker removed', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  failed: { label: 'No notes', cls: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' },
  skipped: { label: 'Skipped', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  not_connected: { label: 'AI not connected', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  manual: { label: 'Notes by hand', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
}
export const PLATFORM: Record<string, string> = { google_meet: 'Google Meet', jitsi: 'Jitsi', zoom: 'Zoom', teams: 'Microsoft Teams', in_person: 'In person', upload: 'Recording upload', other: 'Online' }
export const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Reads pasted transcripts: "[12:05] Riya: text", "00:12:05 Riya - text", or "Riya: text". */
export function parseTranscript(raw: string): Seg[] {
  const out: Seg[] = []
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim(); if (!t) continue
    const m = t.match(/^\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s*[-–]?\s*([^:–-]{1,40}?)\s*[:–-]\s+(.+)$/) ?? t.match(/^()([^:]{1,40}?):\s+(.+)$/)
    if (m) {
      const parts = (m[1] || '').split(':').map(Number); const sec = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts.length === 2 ? parts[0] * 60 + parts[1] : out.at(-1)?.start ?? 0
      out.push({ speaker: m[2].trim(), start: sec, text: m[3].trim() })
    } else if (out.length) out[out.length - 1].text += ' ' + t
    else out.push({ speaker: 'Speaker 1', start: 0, text: t })
  }
  return out
}

/** Reads caption files from Zoom/Meet/Teams (.vtt, .srt, .sbv). Lines like "Riya: text" or "<v Riya>text" keep the speaker. */
export function parseCaptions(raw: string): Seg[] {
  const out: Seg[] = []
  const t = (s: string) => { const m = s.trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/); return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000 : 0 }
  const blocks = raw.replace(/\r/g, '').split(/\n\s*\n/)
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.trim() && !/^WEBVTT|^NOTE|^\d+$/.test(l.trim()))
    const ti = lines.findIndex((l) => /-->|^\d+:\d+:\d+[.,]\d+,\d+:\d+:\d+/.test(l))
    if (ti < 0) continue
    const [a, z] = lines[ti].split(/-->|,(?=\d+:\d+:\d+)/)
    let text = lines.slice(ti + 1).join(' ').trim(), speaker = 'Speaker 1'
    const v = text.match(/^<v\s+([^>]+)>(.*)$/) ?? text.match(/^([^:]{1,40}):\s+(.*)$/)
    if (v) { speaker = v[1].trim(); text = v[2].replace(/<\/v>/g, '').trim() }
    text = text.replace(/<[^>]+>/g, '')
    if (!text) continue
    const last = out.at(-1)
    if (last && last.speaker === speaker && t(a) - (last.end ?? last.start) < 2) { last.text += ' ' + text; last.end = t(z) } else out.push({ speaker, start: Math.round(t(a)), end: Math.round(t(z)), text })
  }
  return out
}
