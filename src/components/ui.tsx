import { FlaskConical } from 'lucide-react'
import Link from 'next/link'
import type { ComponentProps, ReactNode } from 'react'
import { ROLE_LABEL, type Role } from '@/lib/types'

const SIZE = { sm: 'h-11 px-3.5 text-sm', md: 'h-12 px-5', lg: 'h-13 px-6' }
const LOOK = {
  primary: 'bg-blue text-on-blue hover:bg-blue-press',
  secondary: 'border border-line bg-surface text-ink hover:bg-tint',
  ghost: 'text-blue-text hover:bg-tint',
  danger: 'border border-bad text-bad hover:bg-bad-bg',
}
export type Look = keyof typeof LOOK
export const button = (look: Look = 'primary', size: keyof typeof SIZE = 'md') =>
  `inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] font-semibold transition-colors disabled:opacity-60 ${SIZE[size]} ${LOOK[look]}`

/** The official logo file, unchanged. In dark mode it sits on a white pill, per the brand kit. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-flex items-center rounded-lg bg-white ${compact ? 'p-1.5' : 'dark:px-2 dark:py-1.5'}`}>
        {/* Plain img: small fixed files, no resizing needed */}
        {compact ? <img src="/mark.png" alt="NaukriSala" width={26} height={28} /> : <img src="/logo.png" alt="NaukriSala" width={125} height={30} />}
      </span>
      {!compact && <span className="rounded-md bg-tint px-1.5 py-0.5 text-xs font-bold text-blue-text">CRM</span>}
    </span>
  )
}

const AVATAR = ['#3252A4', '#0F766E', '#9A3412', '#6D28D9', '#9D174D', '#166534', '#1E40AF', '#7C4A03']
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const words = name.trim().split(/\s+/)
  const initials = (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase()
  const hash = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.38, background: AVATAR[hash % AVATAR.length] }}>
      {initials}
    </span>
  )
}

const TONE = { blue: 'bg-tint text-blue-text', green: 'bg-ok-bg text-ok', amber: 'bg-warn-bg text-warn', red: 'bg-bad-bg text-bad', grey: 'bg-line/70 text-ink/75' }
export const Pill = ({ tone = 'grey', children }: { tone?: keyof typeof TONE; children: ReactNode }) => (
  <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[tone]}`}>{children}</span>
)
export const RolePill = ({ role }: { role: Role }) => <Pill tone={role === 'caller' ? 'grey' : 'blue'}>{ROLE_LABEL[role]}</Pill>
export const SamplePill = () => <Pill tone="amber"><FlaskConical size={12} /> Sample</Pill>

export function PageHead({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold leading-tight tracking-tight sm:text-2xl">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: { href: string; label: string } }) {
  return (
    <div className="flex flex-col items-center rounded-xl bg-cream px-6 py-12 text-center">
      <span className="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-surface text-blue-text">{icon}</span>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 max-w-sm text-sm text-ink/75">{text}</p>
      {action && <Link href={action.href} className={button('primary', 'sm') + ' mt-5'}>{action.label}</Link>}
    </div>
  )
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
      {error ? <span role="alert" className="shake mt-1.5 block text-sm font-medium text-bad">{error}</span> : hint && <span className="mt-1.5 block text-sm text-muted">{hint}</span>}
    </label>
  )
}
export const inputClass = 'h-12 w-full min-w-0 rounded-[10px] border border-line bg-surface px-3.5 text-base text-ink placeholder:text-muted focus:border-blue aria-invalid:border-bad'
export const Input = ({ error, ...p }: ComponentProps<'input'> & { error?: string }) => <input {...p} aria-invalid={error ? true : undefined} className={inputClass} />
