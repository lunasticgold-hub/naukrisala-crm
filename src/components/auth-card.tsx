import type { ReactNode } from 'react'
import { Logo } from './ui'

export function AuthCard({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-cream p-4">
      <div className="w-full max-w-sm">
        <div className="card p-6 sm:p-8">
          <Logo />
          <h1 className="mb-5 mt-6 text-xl font-bold tracking-tight">{title}</h1>
          {note && <p className="mb-4 rounded-lg bg-warn-bg p-3 text-sm font-medium text-warn">{note}</p>}
          {children}
        </div>
      </div>
    </main>
  )
}
