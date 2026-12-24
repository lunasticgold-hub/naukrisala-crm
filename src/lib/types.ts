export type Role = 'admin' | 'manager' | 'caller'
export const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', manager: 'Manager', caller: 'Member' }

export type Member = {
  id: string
  full_name: string
  email: string
  phone: string | null
  role: Role
  can_send_job_alerts: boolean
  manager_id: string | null
  daily_call_target: number | null
  daily_connect_target: number | null
  daily_demo_target: number | null
  daily_task_target: number | null
  has_real_email: boolean
  is_active: boolean
  is_sample: boolean
  must_change_password: boolean
  theme: 'light' | 'dark'
  last_seen_at: string | null
  created_at: string
  title?: string | null
  whatsapp_number?: string | null
  away_from?: string | null
  away_until?: string | null
}

export type WorkingHours = { start: string; end: string; days: number[] }

/** What every form action returns. `secret` is a temporary password, shown once. */
export type Result = { ok: boolean; message: string; field?: string; secret?: { title: string; keep?: boolean; logins: { name: string; email: string; password: string }[] } } | null
