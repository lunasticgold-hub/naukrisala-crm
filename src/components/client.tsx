'use client'

import { Check, Copy, Eye, EyeOff, LoaderCircle, X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import type { Result } from '@/lib/types'
import { button, inputClass, type Look } from './ui'

export function Submit({ children, busy = 'Saving...', look = 'primary', size = 'md', className = '' }: { children: ReactNode; busy?: string; look?: Look; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const { pending } = useFormStatus()
  return (
    <button disabled={pending} className={`${button(look, size)} ${className}`}>
      {pending ? <><LoaderCircle size={18} className="animate-spin" /> {busy}</> : children}
    </button>
  )
}

export function PasswordInput({ error, ...p }: ComponentProps<'input'> & { error?: string }) {
  const [show, setShow] = useState(false)
  return (
    <span className="relative block">
      <input {...p} type={show ? 'text' : 'password'} aria-invalid={error ? true : undefined} className={inputClass + ' pr-12'} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-[10px] text-muted">
        {show ? <EyeOff size={20} /> : <Eye size={20} />}
      </button>
    </span>
  )
}

/** Bottom sheet on phones, centred window on laptops. */
export function Sheet({ title, onClose, children, locked = false }: { title: string; onClose: () => void; children: ReactNode; locked?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    ;(d.querySelector<HTMLElement>('[data-focus]') ?? d.querySelector<HTMLElement>('[data-body]'))?.focus()
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = ''; d.close() }
  }, [])
  return (
    <dialog
      ref={ref} aria-label={title}
      onCancel={(e) => { e.preventDefault(); if (!locked) onClose() }}
      onMouseDown={(e) => { if (e.target === ref.current && !locked) onClose() }}
      className="rise fixed inset-x-0 bottom-0 top-auto m-0 max-h-[92dvh] w-full max-w-none flex-col overflow-hidden rounded-t-2xl bg-surface p-0 text-ink open:flex sm:inset-0 sm:m-auto sm:h-fit sm:max-w-lg sm:rounded-2xl"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line py-2 pl-5 pr-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {!locked && <button type="button" onClick={onClose} aria-label="Close" className="flex size-11 items-center justify-center rounded-lg text-muted hover:bg-tint"><X size={20} /></button>}
      </div>
      <div data-body tabIndex={-1} className="overflow-y-auto overscroll-contain p-5 outline-none pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  )
}

/** Temporary passwords. Shown once and never stored in readable form. */
export function SecretSheet({ secret, onClose }: { secret: NonNullable<NonNullable<Result>['secret']>; onClose: () => void }) {
  return (
    <Sheet title={secret.title} onClose={onClose} locked>
      <p className="mb-4 rounded-lg bg-warn-bg p-3 text-sm font-medium text-warn">Tap Copy login to copy the username and password, then paste it to them. Passwords are not stored in a readable form, so need it again later? Tap Get login on their row.</p>
      <ul className="space-y-3">
        {secret.logins.map((l) => <Login key={l.email} {...l} />)}
      </ul>
      <p className="mt-4 text-sm text-muted">{secret.keep ? 'This is the password you chose. They can change it later in Settings.' : 'They will choose their own password when they first log in.'}</p>
      <button type="button" onClick={onClose} className={button('primary') + ' mt-5 w-full'}>Done, I have copied it</button>
    </Sheet>
  )
}
function loginMessage(name: string, email: string, password: string) {
  return `Hi ${name.split(' ')[0]}, your NaukriSala CRM login:\n\nOpen: ${location.origin}\nUsername: ${email.replace('@login.naukrisala-crm.in', '')}\nPassword: ${password}\n\nPlease keep this private.`
}

function Login({ name, email, password }: { name: string; email: string; password: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <li className="flex items-center gap-3 rounded-xl border border-line p-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{name}</p>
        <p className="break-all text-sm text-muted">{email.endsWith('@login.naukrisala-crm.in') ? 'Username: ' + email.slice(0, -24) : email}</p>
        <p data-testid="temp-password" className="mt-1 select-all font-mono text-base font-semibold">{password}</p>
      </div>
      <button type="button" className={button(copied ? 'secondary' : 'primary', 'sm')} onClick={async () => { await navigator.clipboard.writeText(loginMessage(name, email, password)); setCopied(true) }}>
        {copied ? <><Check size={18} /> Copied</> : <><Copy size={18} /> Copy login</>}
      </button>
    </li>
  )
}

const ToastContext = createContext<(r: Result) => void>(() => {})
export const useToast = () => useContext(ToastContext)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Result>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = useCallback((r: Result) => {
    clearTimeout(timer.current)
    setToast(r)
    timer.current = setTimeout(() => setToast(null), r?.ok ? 4000 : 7000)
  }, [])
  return (
    <ToastContext value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-50 flex justify-center lg:bottom-6">
        {toast && <p className={`rise pointer-events-auto rounded-xl px-4 py-3 text-sm font-medium shadow-lg ${toast.ok ? 'bg-ink text-bg' : 'border border-bad bg-bad-bg text-bad'}`}>{toast.message}</p>}
      </div>
    </ToastContext>
  )
}
