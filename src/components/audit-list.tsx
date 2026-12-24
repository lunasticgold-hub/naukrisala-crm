import Link from 'next/link'
import { clock, dateTime } from '@/lib/format'
import { ROLE_LABEL, type Role, type WorkingHours } from '@/lib/types'
import { Avatar } from './ui'

export type AuditRow = { id: number; actor_id: string | null; actor_name: string; action: string; entity_type: string; entity_id: string; entity_name: string | null; changes: Record<string, { from?: unknown; to?: unknown }>; created_at: string }

const VERB: Record<string, string> = {
  job_alerts_access: 'changed Job Alerts access of', job_alerts_generated: 'generated the job alert queue:', job_alert_claimed: 'opened the job alert of', job_alert_released: 'released the job alert of', job_alert_sent: 'sent the job alert to', job_alert_skipped: 'skipped the job alert of',
  job_alert_opted_out: 'opted out of job alerts:', job_alert_reactivated: 'reactivated job alerts for', job_alerts_cutover: 'set the job alert start date:', job_alerts_test: 'chose the job alert',
  user_added: 'added', user_updated: 'changed', user_deactivated: 'deactivated', user_reactivated: 'reactivated',
  sample_user_removed: 'removed sample user', password_reset: 'reset the password of', setting_updated: 'changed',
  moved_to_trash: 'moved to Trash:', restored: 'restored from Trash:', deleted_forever: 'permanently deleted:', auto_deleted_after_30_days: 'auto-deleted after 30 days in Trash:', brain_ai_connected: 'switched on', brain_ai_settings: 'changed the limits of',
}
const LABEL: Record<string, string> = { can_send_job_alerts: 'Can send job alerts', full_name: 'Name', email: 'Email', phone: 'Mobile', role: 'Role', manager_id: 'Reports to', daily_call_target: 'Call target', daily_connect_target: 'Connect target', daily_demo_target: 'Demo target', daily_task_target: 'Task target', value: 'Value' }
const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function show(key: string, v: unknown, names: Record<string, string>) {
  if (v === null || v === undefined || v === '') return 'none'
  if (key === 'role') return ROLE_LABEL[v as Role]
  if (key === 'manager_id') return names[v as string] ?? 'a removed user'
  if (key === 'value') { const w = v as WorkingHours; if (!w?.start || !w.days) return JSON.stringify(v).replace(/[{}"]/g, '').replace(/_/g, ' ').replace(/,/g, ', ').replace(/:/g, ': ').slice(0, 200); return `${clock(w.start)} to ${clock(w.end)}, ${w.days.map((d) => DAYS[d]).join(' ')}` }
  return String(v)
}

export function AuditList({ rows, names }: { rows: AuditRow[]; names: Record<string, string> }) {
  return (
    <ul className="card divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id} className="flex gap-3 px-4 py-3">
          <Avatar name={r.actor_name} size={32} />
          <div className="min-w-0 flex-1">
            <p className="text-sm">
              <b className="font-semibold">{r.actor_name}</b> {VERB[r.action] ?? r.action}{' '}
              {r.entity_type === 'user' && names[r.entity_id] ? <Link href={`/team/${r.entity_id}`} className="font-semibold text-blue-text hover:underline">{r.entity_name}</Link> : <b className="font-semibold">{r.entity_name}</b>}
            </p>
            {Object.entries(r.changes).filter(([k]) => LABEL[k]).map(([k, c]) => (
              <p key={k} className="break-words text-sm text-muted">{LABEL[k]}: {'from' in c && <>{show(k, c.from, names)} → </>}<span className="text-ink">{show(k, c.to, names)}</span></p>
            ))}
            <p className="mt-0.5 text-xs text-muted">{dateTime(r.created_at)}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
