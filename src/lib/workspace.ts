// Shared types and helpers for the team workspace (departments, people progress, Brain, founder calls).

export type Dept = { id: string; name: string; short: string; description: string | null; lead_user_id: string | null; colour: string; icon: string; status: 'active' | 'planned' | 'tbc'; is_private_default: boolean; sort: number }
export type Line = { user_id: string; manager_id: string; line_type: 'solid' | 'dotted'; is_primary: boolean }
export type Placeholder = { id: string; label: string; description: string | null; manager_id: string | null; dotted_manager_id: string | null; department_id: string | null; status: 'planned' | 'tbc'; sort: number }
export type Dir = { id: string; full_name: string; role: 'admin' | 'manager' | 'caller'; title: string | null; departments: string[] }
export type Rag = 'green' | 'amber' | 'red' | 'away'
export type Progress = {
  id: string; full_name: string; role: 'admin' | 'manager' | 'caller'; title: string | null; departments: string[]; managers: string[]; is_away: boolean; last_active: string | null
  due: number; due_so_far: number; done_of_due: number; done: number; overdue: number; overdue_24: number; blocked: number; blocked_24: number; in_progress: number; not_started: number
  open_tasks: number; workload: number; update_today: boolean; update_late: boolean; update_missing: boolean; streak: number; calls: number; connected: number; demos: number
  pct: number | null; rag: Rag; rag_reason: string | null
}
export type BoardTask = { id: string; title: string; status: 'todo' | 'in_progress' | 'blocked' | 'submitted' | 'completed' | 'cancelled'; priority: string; due_at: string | null; assignee_id: string; assignee_name: string; department_id: string | null; progress_percent: number; updated_at: string; completed_at: string | null; block_reason: string | null; full_access: boolean }
export type Announcement = { id: string; title: string; body: string | null; department_id: string | null; pinned_until: string | null; author_id: string | null; author_name: string; created_at: string }
export type Event = { id: number; actor_id: string | null; actor_name: string; event_type: string; entity_type: string; entity_id: string | null; department_id: string | null; person_id: string | null; summary: string; created_at: string }
export type Kpi = { id: number; department_id: string; name: string; unit: string; source: string; daily_target: number | null; weekly_target: number | null; value: number }
export type Goal = { id: string; title: string; user_id: string | null; department_id: string | null; kpi_id: number | null; kpi_name: string | null; unit: string; target: number; actual: number; pct: number; period_start: string; period_end: string; proof_link: string | null; manual: boolean; can_edit: boolean }
export type Card = {
  id: string; full_name: string; role: 'admin' | 'manager' | 'caller'; title: string | null; is_active: boolean; removed: boolean; is_sample: boolean; joined: string; last_seen_at: string | null
  away_from: string | null; away_until: string | null
  departments: { id: string; name: string; short: string; colour: string; lead: boolean; can_publish: boolean }[]
  managers: { id: string; name: string; type: 'solid' | 'dotted'; primary: boolean }[]
  reports: { id: string; name: string; type: 'solid' | 'dotted'; primary: boolean; title: string | null }[]
  can_manage: boolean; contact: { email: string; phone: string | null; whatsapp: string | null; has_real_email: boolean } | null
}

export const SECTIONS_EXTRA = [
  { id: 'company', name: 'Company', short: 'Company', colour: '#3252A4' },
  { id: 'decisions', name: 'Decisions log', short: 'Decisions', colour: '#0F172A' },
  { id: 'meetings', name: 'Meeting notes', short: 'Meetings', colour: '#0E7490' },
]
export const PAGE_TYPES: [string, string][] = [['sop', 'SOP / process'], ['script', 'Script'], ['faq', 'FAQ'], ['decision', 'Decision record'], ['meeting_notes', 'Meeting notes'], ['training', 'Training'], ['template', 'Template'], ['link', 'File / link'], ['announcement', 'Announcement'], ['page', 'Page']]
export const typeLabel = (t: string) => PAGE_TYPES.find(([k]) => k === t)?.[1] ?? 'Page'
export type BrainPage = { id: string; title: string; body: string; section: string; page_type: string; tags: string[]; owner_id: string | null; status: 'draft' | 'published' | 'archived'; pinned: boolean; start_here: string[]; link_url: string | null; version: number; helpful_yes: number; helpful_no: number; source_meeting_id: string | null; created_by: string | null; updated_by: string | null; created_at: string; updated_at: string; published_at: string | null }
export type BrainHit = { id: string; title: string; section: string; page_type: string; status: string; tags: string[]; snippet: string; rank: number; updated_at: string; pinned: boolean }

export const TOPICS: [string, string][] = [['decision', 'Decision needed'], ['help', 'Help / blocked'], ['update', 'Update'], ['idea', 'Idea'], ['personal', 'Personal']]
export const topicLabel = (t: string) => TOPICS.find(([k]) => k === t)?.[1] ?? t
export type FounderSettings = { founder_id: string; founder_name: string; is_founder: boolean; slot_minutes: number; buffer_minutes: number; min_notice_hours: number; max_advance_days: number; max_active_per_member: number; max_per_day: number; approval: 'auto' | 'approve'; windows: Record<string, [string, string][]> }
export type FounderCall = { id: string; member_id: string; admin_id: string; starts_at: string; ends_at: string; topic_type: string; agenda: string; linked_task_id: string | null; status: 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'completed' | 'no_show' | 'expired'; is_urgent: boolean; meet_link: string | null; link_kind: string | null; calendar_event_id: string | null; meeting_id: string | null; note_taker_on: boolean; outcome_type: string | null; outcome: string | null; cancel_reason: string | null; decline_reason: string | null; reschedule_count: number; history: { at: string; by: string; what: string; from?: string; to?: string; reason?: string }[]; created_at: string }
export const CALL_STATE: Record<string, { label: string; tone: 'blue' | 'green' | 'amber' | 'red' | 'grey' }> = {
  pending: { label: 'Waiting for approval', tone: 'amber' }, confirmed: { label: 'Confirmed', tone: 'green' }, declined: { label: 'Declined', tone: 'red' }, cancelled: { label: 'Cancelled', tone: 'grey' },
  completed: { label: 'Done', tone: 'blue' }, no_show: { label: 'No-show', tone: 'red' }, expired: { label: 'Expired', tone: 'grey' },
}

export const RAG: Record<Rag, { label: string; dot: string; pill: string }> = {
  green: { label: 'On track', dot: 'bg-ok', pill: 'bg-ok-bg text-ok' },
  amber: { label: 'At risk', dot: 'bg-warn', pill: 'bg-warn-bg text-warn' },
  red: { label: 'Stuck', dot: 'bg-bad', pill: 'bg-bad-bg text-bad' },
  away: { label: 'Away', dot: 'bg-muted', pill: 'bg-line/70 text-ink/75' },
}
export const BOARD_COLS: [BoardTask['status'], string][] = [['todo', 'Not started'], ['in_progress', 'In progress'], ['blocked', 'Blocked'], ['submitted', 'In review'], ['completed', 'Done']]

/** IST helpers. Everything is shown in India time. */
export const istDay = (d = new Date()) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10)
export const istTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
export const istDate = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', ...opts })
export const istWhen = (iso: string) => `${istDate(iso)}, ${istTime(iso)}`
export function weekRange(offset = 0) {
  const today = new Date(Date.now() + 330 * 60000); const dow = (today.getUTCDay() + 6) % 7
  const mon = new Date(today.getTime() - (dow - offset * 7) * 864e5)
  const sun = new Date(mon.getTime() + 6 * 864e5)
  return { from: mon.toISOString().slice(0, 10), to: sun.toISOString().slice(0, 10) }
}
export const roleName = (r: string) => (r === 'admin' ? 'Admin' : r === 'manager' ? 'Manager' : 'Member')

export function toCsv(rows: (string | number | boolean | null)[][]) {
  return rows.map((r) => r.map((c) => { const s = c == null ? '' : String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }).join(',')).join('\n')
}

/** Everyone below a manager through solid lines (primary or second manager). */
export function chainOf(lines: Line[], manager: string) {
  const out = new Set<string>(); const q = [manager]
  while (q.length) { const m = q.pop()!; for (const l of lines) if (l.manager_id === m && l.line_type === 'solid' && !out.has(l.user_id)) { out.add(l.user_id); q.push(l.user_id) } }
  return out
}
