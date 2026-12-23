export type Stage = 'new' | 'assigned' | 'attempting' | 'connected' | 'interested' | 'demo_booked' | 'demo_attended' | 'counselling_done' | 'payment_pending' | 'enrolled' | 'not_interested' | 'wrong_number' | 'lost' | 'on_hold'
export type Outcome = 'connected' | 'no_answer' | 'busy' | 'switched_off' | 'wrong_number' | 'call_later' | 'interested' | 'demo_booked' | 'not_interested' | 'already_enrolled' | 'converted'
export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'submitted' | 'completed' | 'cancelled'

export type Lead = {
  id: string; full_name: string; mobile: string; whatsapp: string | null; email: string | null; city: string | null; state: string | null
  graduation_year: number | null; current_profile: string | null; experience_years: number | null; current_company: string | null
  course: string | null; source: string; source_url: string | null; preferred_channel: string; priority: 'hot' | 'warm' | 'cold'
  owner_id: string | null; stage: Stage; lost_reason: string | null; next_follow_up_at: string | null; last_contacted_at: string | null
  attempts: number; demo_at: string | null; is_sample: boolean; created_at: string; updated_at: string
}
export type Call = { id: string; lead_id: string; caller_id: string; outcome: Outcome; duration_s: number; note: string | null; next_follow_up_at: string | null; task_id: string | null; created_at: string }
export type Task = {
  id: string; title: string; description: string | null; type: string; lead_id: string | null; call_id: string | null; assignee_id: string; assigner_id: string | null
  priority: 'urgent' | 'high' | 'normal' | 'low'; due_at: string | null; status: TaskStatus; proof_required: boolean; proof: string | null; block_reason: string | null
  review_comment: string | null; is_auto: boolean; completed_at: string | null; created_at: string
  approval_status: Approval; approved_by: string | null; approved_at: string | null; admin_comment: string | null
  source_type: 'manual' | 'meeting' | 'call' | 'system'; source_meeting_id: string | null; source_quote: string | null; source_ts: number | null
  needs_confirmation: boolean; submitted_at: string; parent_id: string | null; content_id?: string | null
}
/** Work that lives in its own workspace. The task is only a linked entry. */
export const taskHome = (t: { content_id?: string | null }) => (t.content_id ? { href: `/content/${t.content_id}`, label: 'Content Studio' } : null)
export type Approval = 'not_required' | 'pending' | 'approved' | 'sent_back' | 'rejected'
export const isLive = (t: Pick<Task, 'approval_status'>) => t.approval_status === 'not_required' || t.approval_status === 'approved'
/** Task status colours, same everywhere. Always shown with text, never colour alone. */
export const TASK_STATE: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Waiting for Admin review', cls: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200' },
  sent_back: { label: 'Sent back', cls: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200' },
  rejected: { label: 'Not approved', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  todo: { label: 'To do', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200' },
  in_progress: { label: 'In progress', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  blocked: { label: 'Blocked', cls: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' },
  submitted: { label: 'Proof sent', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' },
  completed: { label: 'Done', cls: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200' },
  cancelled: { label: 'Cancelled', cls: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
}
export const taskState = (t: Pick<Task, 'approval_status' | 'status'>) => TASK_STATE[isLive(t) ? t.status : t.approval_status]
export type Activity = { id: number; lead_id: string | null; task_id: string | null; actor_id: string | null; actor_name: string; kind: string; summary: string; meta: Record<string, unknown>; created_at: string }
export type Template = { key: string; name: string; body: string }

/** Stage order, label and colour. Same colours on every screen. */
export const STAGES: { key: Stage; label: string; cls: string; open: boolean }[] = [
  { key: 'new', label: 'New', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200', open: true },
  { key: 'assigned', label: 'Assigned', cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200', open: true },
  { key: 'attempting', label: 'Attempting', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200', open: true },
  { key: 'connected', label: 'Connected', cls: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200', open: true },
  { key: 'interested', label: 'Interested', cls: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200', open: true },
  { key: 'demo_booked', label: 'Demo Booked', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200', open: true },
  { key: 'demo_attended', label: 'Demo Attended', cls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200', open: true },
  { key: 'counselling_done', label: 'Counselling Done', cls: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200', open: true },
  { key: 'payment_pending', label: 'Payment Pending', cls: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200', open: true },
  { key: 'enrolled', label: 'Enrolled', cls: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200', open: false },
  { key: 'on_hold', label: 'On Hold', cls: 'bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200', open: true },
  { key: 'not_interested', label: 'Not Interested', cls: 'bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300', open: false },
  { key: 'lost', label: 'Lost', cls: 'bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300', open: false },
  { key: 'wrong_number', label: 'Wrong Number', cls: 'border border-red-500 text-red-700 dark:text-red-300', open: false },
]
export const stageOf = (s: Stage) => STAGES.find((x) => x.key === s)!

export const OUTCOMES: { key: Outcome; label: string; stage?: Stage; needs?: 'next' | 'demo' | 'reason' }[] = [
  { key: 'connected', label: 'Connected' },
  { key: 'no_answer', label: 'No Answer', needs: 'next' },
  { key: 'busy', label: 'Busy', needs: 'next' },
  { key: 'switched_off', label: 'Switched Off' },
  { key: 'call_later', label: 'Call Later', needs: 'next' },
  { key: 'interested', label: 'Interested', stage: 'interested' },
  { key: 'demo_booked', label: 'Demo Booked', stage: 'demo_booked', needs: 'demo' },
  { key: 'not_interested', label: 'Not Interested', stage: 'not_interested', needs: 'reason' },
  { key: 'wrong_number', label: 'Wrong Number', stage: 'wrong_number' },
  { key: 'already_enrolled', label: 'Enrolled Elsewhere', stage: 'lost' },
  { key: 'converted', label: 'Converted', stage: 'enrolled' },
]
/** Outcomes where the comment is required, with a hint of what to write. Same rule in the database (app.comment_check). */
export const COMMENT_NEEDED: Partial<Record<Outcome, string>> = { call_later: 'Why later, and what to say next time', not_interested: 'What did they say?', already_enrolled: 'Where did they enrol, if known?', converted: 'Amount paid or next step' }
export const COMMENT_CHIPS = ['Call tomorrow', 'Fee concern', 'Parent to decide', 'Demo link sent', 'Wrong person', 'Already joined elsewhere']
export const outcomeLabel = (o: string) => OUTCOMES.find((x) => x.key === o)?.label ?? o

export const SOURCES = ['Website Popup', 'Demo Sign-up', 'Counselling Form', 'Contact Form', 'Chat', 'Call-back', 'Meta Ad', 'Google Ad', 'WhatsApp', 'Referral', 'Walk-in', 'CSV Import', 'Manual']
export const LOST_REASONS = ['Fees too high', 'Joined another course', 'Got a job', 'Not the right course', 'No response for long', 'Not eligible', 'Just exploring', 'Other']
export const TASK_TYPES = ['Call Follow-up', 'Demo Booking', 'Demo Reminder', 'Payment Follow-up', 'Document Collection', 'Lead Research', 'Content', 'Operations', 'Other']
export const PRIORITY = { hot: { label: 'Hot', cls: 'text-red-700 dark:text-red-300' }, warm: { label: 'Warm', cls: 'text-amber-700 dark:text-amber-300' }, cold: { label: 'Cold', cls: 'text-slate-500 dark:text-slate-400' } }
export const CLOSED: Stage[] = ['enrolled', 'not_interested', 'wrong_number', 'lost']

/** Fill a WhatsApp template. {date}/{time} come from the lead's demo or follow-up time. */
export function fillTemplate(body: string, lead: Pick<Lead, 'full_name' | 'course' | 'demo_at' | 'next_follow_up_at'>, caller: string) {
  const when = lead.demo_at ?? lead.next_follow_up_at
  const d = when ? new Date(when) : null
  const date = d ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long' }).format(d) : '{date}'
  const time = d ? new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(d) : '{time}'
  return body.replaceAll('{name}', lead.full_name.replace('[Sample] ', '').split(' ')[0]).replaceAll('{caller}', caller.split(' ')[0])
    .replaceAll('{course}', lead.course && lead.course !== 'Not sure yet' ? lead.course : 'NaukriSala').replaceAll('{date}', date).replaceAll('{time}', time)
}

/** Follow-up state for colour: overdue red, today amber, later muted. */
export function dueState(iso: string | null): 'overdue' | 'today' | 'later' | null {
  if (!iso) return null
  const d = new Date(iso), now = new Date()
  if (d < now) return 'overdue'
  const day = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(x)
  return day(d) === day(now) ? 'today' : 'later'
}
export function shortWhen(iso: string) {
  const d = new Date(iso), now = new Date()
  const day = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(x)
  const t = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(d)
  if (day(d) === day(now)) return 'Today ' + t
  if (day(d) === day(new Date(now.getTime() + 864e5))) return 'Tomorrow ' + t
  if (day(d) === day(new Date(now.getTime() - 864e5))) return 'Yesterday ' + t
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }).format(d) + ', ' + t
}
export function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} hr ago`
  return `${Math.round(m / 1440)} days ago`
}
/** IST date-time for a chip: base date at hh:mm, or now + minutes. Returns a value for <input type="datetime-local">. */
export function chipTime(kind: '2h' | 'tom11' | 'tom4' | '3d') {
  const now = new Date()
  const ist = new Date(now.getTime() + 330 * 60000)
  const make = (days: number, h: number, m = 0) => {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + days, h, m))
    return d.toISOString().slice(0, 16)
  }
  if (kind === '2h') return new Date(now.getTime() + 2 * 3600e3 + 330 * 60000).toISOString().slice(0, 16)
  if (kind === 'tom11') return make(1, 11)
  if (kind === 'tom4') return make(1, 16)
  return make(3, 11)
}
/** <input datetime-local> value (IST wall time) to ISO. */
export const istToIso = (v: string) => (v ? new Date(v + ':00+05:30').toISOString() : '')
export const isoToIst = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 16) : '')
