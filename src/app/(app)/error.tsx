'use client'
import { button } from '@/components/ui'

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="card mx-auto max-w-md p-6 text-center">
      <h1 className="text-lg font-semibold">This screen did not load</h1>
      <p className="mt-1 text-sm text-muted">Check your internet, then try again.</p>
      <button onClick={reset} className={button() + ' mt-5'}>Try again</button>
    </div>
  )
}
