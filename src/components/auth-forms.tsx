'use client'

import { MailCheck } from 'lucide-react'
import Link from 'next/link'
import { changePassword, forgotPassword, login, setupFirstAdmin, signup } from '@/lib/actions'
import type { Result } from '@/lib/types'
import { useForm } from '@/lib/use-form'
import { PasswordInput, Submit } from './client'
import { button, Field, Input } from './ui'

const General = ({ r }: { r: Result }) => (r && !r.ok && !r.field ? <p role="alert" className="rounded-lg bg-bad-bg p-3 text-sm font-medium text-bad">{r.message}</p> : null)
export function LoginForm({ signup: open }: { signup: boolean }) {
  const { r, run, err, was } = useForm(login)
  return (
    <form action={run} noValidate className="space-y-4">
      <General r={r} />
      <Field label="Username or email" error={err('email')}><Input name="email" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" defaultValue={was('email')} error={err('email')} /></Field>
      <Field label="Password" error={err('password')}><PasswordInput name="password" autoComplete="current-password" error={err('password')} /></Field>
      <Submit busy="Logging in..." size="lg" className="w-full">Log in</Submit>
      <Link href="/forgot-password" className={button('ghost', 'sm') + ' w-full'}>Forgot password</Link>
      {open && <div className="border-t border-line pt-4 text-center"><p className="mb-2 text-sm text-muted">New here?</p><Link href="/signup" className={button('secondary') + ' w-full'}>Create account</Link></div>}
    </form>
  )
}

export function SignupForm() {
  const { r, run, err, was } = useForm(signup)
  return (
    <form action={run} noValidate className="space-y-4">
      <General r={r} />
      <Field label="Full name" error={err('full_name')}><Input name="full_name" autoComplete="name" maxLength={80} defaultValue={was('full_name')} error={err('full_name')} /></Field>
      <Field label="Username or email" hint="You log in with this. Forgot password works only with an email." error={err('email')}><Input name="email" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" defaultValue={was('email')} error={err('email')} /></Field>
      <Field label="Mobile (optional)" error={err('phone')}><Input name="phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" defaultValue={was('phone')} error={err('phone')} /></Field>
      <Field label="Which team or work are you joining for? (optional)" error={err('about')}><Input name="about" autoComplete="off" maxLength={300} defaultValue={was('about')} /></Field>
      <Field label="Password" hint="At least 8 characters, with a letter and a number." error={err('password')}><PasswordInput name="password" autoComplete="new-password" error={err('password')} /></Field>
      <Field label="Password again" error={err('confirm')}><PasswordInput name="confirm" autoComplete="new-password" error={err('confirm')} /></Field>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <Submit busy="Creating..." size="lg" className="w-full">Create account</Submit>
      <Link href="/login" className={button('ghost', 'sm') + ' w-full'}>I already have an account</Link>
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
