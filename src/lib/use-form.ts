'use client'
import { useActionState } from 'react'
import type { Result } from './types'

type State = { r: Result; f: FormData | null }

/** Runs a form action and keeps what was typed when there is an error to fix. */
export function useForm(action: (r: Result, f: FormData) => Promise<Result>) {
  const [{ r, f }, run, pending] = useActionState<State, FormData>(async (prev, data) => ({ r: await action(prev.r, data), f: data }), { r: null, f: null })
  return {
    r, run, pending,
    err: (field: string) => (r && !r.ok && r.field === field ? r.message : undefined),
    was: (field: string, saved: string | number | null = '') => String(f?.get(field) ?? saved ?? ''),
  }
}
