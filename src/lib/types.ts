export type Role = 'admin' | 'manager' | 'caller'
export const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', manager: 'Manager', caller: 'Caller' }

export type Member = {
  id: string
  full_name: string
  email: string
  phone: string | null
  role: Role
  manager_id: string | null
  daily_call_target: number
  daily_connect_target: number
  daily_demo_target: number
  daily_task_target: number
  is_active: boolean
  is_sample: boolean
  must_change_password: boolean
  theme: 'light' | 'dark'
  last_seen_at: string | null
  created_at: string
}

export type WorkingHours = { start: string; end: string; days: number[] }

/** What every form action returns. `secret` is a temporary password, shown once. */
export type Result = { ok: boolean; message: string; field?: string; secret?: { title: string; logins: { name: string; email: string; password: string }[] } } | null
