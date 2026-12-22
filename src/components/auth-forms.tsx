'use client'

import { MailCheck } from 'lucide-react'
import Link from 'next/link'
import { changePassword, forgotPassword, login, setupFirstAdmin } from '@/lib/actions'
import type { Result } from '@/lib/types'
import { useForm } from '@/lib/use-form'
import { PasswordInput, Submit } from './client'
import { button, Field, Input } from './ui'

const General = ({ r }: { r: Result }) => (r && !r.ok && !r.field ? <p role="alert" className="rounded-lg bg-bad-bg p-3 text-sm font-medium text-bad">{r.message}</p> : null)
export function LoginForm() {
  const { r, run, err, was } = useForm(login)
  return (
    <form action={run} noValidate className="space-y-4">
      <General r={r} />
      <Field label="Username or email" error={err('email')}><Input name="email" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" defaultValue={was('email')} error={err('email')} /></Field>
      <Field label="Password" error={err('password')}><PasswordInput name="password" autoComplete="current-password" error={err('password')} /></Field>
      <Submit busy="Logging in..." size="lg" className="w-full">Log in</Submit>
      <Link href="/forgot-password" className={button('ghost', 'sm') + ' w-full'}>Forgot password</Link>
    </form>
  )
}

export function ForgotForm() {
  const { r, run, err, was } = useForm(forgotPassword)
  if (r?.ok) return <div className="text-center"><MailCheck className="mx-auto mb-3 text-ok" size={32} /><p>{r.message}</p><Link href="/login" className={button('secondary') + ' mt-5 w-full'}>Back to login</Link></div>
  return (
    <form action={run} noValidate className="space-y-4">
      <p className="rounded-lg bg-tint p-3 text-sm">Fastest way: ask your Admin. They can give you a new password in one tap.</p>
      <General r={r} />
      <Field label="Email" error={err('email')}><Input name="email" type="email" autoComplete="username" defaultValue={was('email')} error={err('email')} /></Field>
      <Submit busy="Sending..." size="lg" className="w-full">Email me a reset link</Submit>
      <Link href="/login" className={button('ghost', 'sm') + ' w-full'}>Back to login</Link>
    </form>
  )
}

function NewPassword({ err }: { err: (f: string) => string | undefined }) {
  return (
    <>
      <Field label="New password" hint="At least 8 characters, with a letter and a number." error={err('password')}><PasswordInput name="password" autoComplete="new-password" error={err('password')} /></Field>
      <Field label="New password again" error={err('confirm')}><PasswordInput name="confirm" autoComplete="new-password" error={err('confirm')} /></Field>
    </>
  )
}

export function ChangePasswordForm({ askCurrent }: { askCurrent: boolean }) {
  const { r, run, err } = useForm(changePassword)
  return (
    <form action={run} noValidate className="space-y-4">
      <General r={r} />
      {r?.ok && <p role="status" className="rounded-lg bg-ok-bg p-3 text-sm font-medium text-ok">{r.message}</p>}
      {askCurrent && <Field label="Current password" error={err('current')}><PasswordInput name="current" autoComplete="current-password" error={err('current')} /></Field>}
      <NewPassword err={err} />
      <Submit className="w-full">Save new password</Submit>
    </form>
  )
}

export function SetupForm() {
  const { r, run, err, was } = useForm(setupFirstAdmin)
  return (
    <form action={run} noValidate className="space-y-4">
      <General r={r} />
      <Field label="Setup code" hint="The one-time code Claude gave you." error={err('code')}><PasswordInput name="code" autoComplete="off" error={err('code')} /></Field>
      <Field label="Your full name" error={err('full_name')}><Input name="full_name" autoComplete="name" defaultValue={was('full_name')} error={err('full_name')} /></Field>
      <Field label="Your login email" error={err('email')}><Input name="email" type="email" autoComplete="username" defaultValue={was('email')} error={err('email')} /></Field>
      <NewPassword err={err} />
      <Submit busy="Creating..." size="lg" className="w-full">Create Admin login</Submit>
    </form>
  )
}
