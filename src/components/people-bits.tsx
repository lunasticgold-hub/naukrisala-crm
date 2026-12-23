import Link from 'next/link'
import type { ReactNode } from 'react'
import { RAG, type Dept, type Rag } from '@/lib/workspace'

export const RagDot = ({ rag, label = true }: { rag: Rag; label?: boolean }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold"><span aria-hidden className={`size-2.5 rounded-full ${RAG[rag].dot}`} />{label ? RAG[rag].label : <span className="sr-only">{RAG[rag].label}</span>}</span>
)
export const RagPill = ({ rag, reason }: { rag: Rag; reason?: string | null }) => (
  <span title={reason ?? undefined} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${RAG[rag].pill}`}><span aria-hidden className={`size-2 rounded-full ${RAG[rag].dot}`} />{RAG[rag].label}</span>
)
export const DeptChip = ({ d, href = true }: { d: Pick<Dept, 'id' | 'short' | 'colour'>; href?: boolean }) => {
  const inner = <><span aria-hidden className="size-2 rounded-full" style={{ background: d.colour }} />{d.short}</>
  const cls = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-semibold'
  return href ? <Link href={`/departments/${d.id}`} className={cls + ' hover:bg-tint'}>{inner}</Link> : <span className={cls}>{inner}</span>
}

/** Progress ring, 0-100. Colour follows the RAG thresholds when given. */
export function Ring({ pct, label, sub, size = 92, tone = 'blue' }: { pct: number | null; label: string; sub?: ReactNode; size?: number; tone?: 'blue' | 'ok' | 'warn' | 'bad' }) {
  const r = (size - 10) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pct ?? 0))
  const col = { blue: 'var(--blue)', ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)' }[tone]
  return (
    <figure className="flex flex-col items-center text-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${pct == null ? 'nothing due' : pct + '%'}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="fill-ink text-lg font-bold">{pct == null ? '—' : `${pct}%`}</text>
      </svg>
      <figcaption className="mt-1 text-sm font-semibold">{label}</figcaption>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </figure>
  )
}
export const toneFor = (pct: number | null, green = 70, amber = 40) => (pct == null ? 'blue' : pct >= green ? 'ok' : pct >= amber ? 'warn' : 'bad') as 'blue' | 'ok' | 'warn' | 'bad'

export function Stat({ label, value, href, tone, sub }: { label: string; value: ReactNode; href?: string; tone?: 'bad' | 'warn' | 'ok'; sub?: ReactNode }) {
  const body = <><span className="block text-sm text-muted">{label}</span><span className={`block text-2xl font-bold tabular-nums sm:text-3xl ${tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : tone === 'ok' ? 'text-ok' : ''}`}>{value}</span>{sub && <span className="block text-xs text-muted">{sub}</span>}</>
  return href ? <Link href={href} className="card block min-w-0 p-3.5 transition-colors hover:border-blue sm:p-4">{body}</Link> : <div className="card min-w-0 p-3.5 sm:p-4">{body}</div>
}

export const Section = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="min-w-0"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">{title}</h2>{action}</div>{children}</section>
)
