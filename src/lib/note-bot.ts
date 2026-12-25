import type { Seg } from './meetings'

/** One visit of "NaukriSala Notes" to a meeting, as the database keeps it. */
export type Run = { id: string; state: string; why: string | null; join_at: string; until: string; partial: boolean; left_n: number; lost: number; timeline: { s: string; at: string }[] }
export type BotState = { on: boolean; online: boolean; key?: boolean; seen_at?: string | null; calendar_at?: string | null; calendar_error?: string | null
  health?: { ok?: boolean; at?: string; version?: string; bot?: boolean; speech?: boolean; browser?: boolean; meet?: boolean } }
export const OPEN = ['scheduled', 'joining', 'lobby', 'listening', 'writing']

export const STEP: Record<string, string> = { scheduled: 'Scheduled', joining: 'Joining', lobby: 'In the lobby', listening: 'Listening', writing: 'Meeting over', done: 'Text ready', failed: 'No notes', skipped: 'Skipped', cancelled: 'Cancelled' }
/** Why it ended or never joined, in plain words. An unknown reason is said to be unknown. */
export const WHY: Record<string, string> = {
  not_admitted: 'Nobody admitted “NaukriSala Notes” from the lobby within 10 minutes, so it left.',
  refused: 'The host refused “NaukriSala Notes”, or Google Meet did not let it in.',
  google_check: 'Google asked it to prove it is a person. The note taker does not do that, so it could not join.',
  page_changed: 'Google Meet’s page looks different now and the note taker could not find its way in. It needs an update.',
  join_failed: 'It could not join this meeting. Check that the link opens.',
  crashed: 'The note taker stopped working during this meeting.', server_lost: 'Its server stopped answering during this meeting.',
  offline: 'The note taker’s server is offline, so it could not join.', busy: 'It was still in another meeting. It can be in one meeting at a time.',
  paused: 'The note taker was paused or switched off.', skipped_here: 'You chose to skip this meeting.', skipped_series: 'You chose to skip this series.',
  calendar_gone: 'This event was cancelled, declined or moved in Google Calendar.', nothing_heard: 'It was in the meeting but heard no clear speech, so there is nothing to write.',
  alone: 'It left after 5 minutes without anyone speaking.', removed_or_ended: 'The host ended the meeting or removed the note taker.', stopped: 'It was removed from the CRM.',
  too_long: 'It left after 4 hours, the longest it stays.', discarded: 'You threw these notes away.',
}
export const why = (k: string | null) => (k ? WHY[k] ?? 'The reason is not known.' : null)
export type Line = { id: string; speaker: string; text: string; start_s: number; end_s: number | null; unclear: boolean }
export const toSeg = (l: Line): Seg => ({ speaker: l.speaker || 'Speaker not clear', start: Number(l.start_s), end: l.end_s == null ? undefined : Number(l.end_s), text: l.text, ...(l.unclear ? { confidence: 0.5 } : {}) })
/** Only real Meet links: the note taker cannot join anything else. */
export const isMeet = (link: string | null | undefined) => /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?|$)/i.test(link ?? '')
