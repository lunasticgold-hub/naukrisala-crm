'use client'

import { UserPlus } from 'lucide-react'
import { useState, useTransition } from 'react'
import { approveSignup, declineSignup, setSignupOpen } from '@/lib/actions'
import { showLogin, showPhone } from '@/lib/format'
import { ago } from '@/lib/leads'
import type { Result } from '@/lib/types'
import { useToast } from './client'
import { Avatar, button, inputClass } from './ui'

export type Signup = { id: string; full_name: string; email: string; phone: string | null; about: string | null; created_at: string }
export function SignupAdmin({ list, open, depts, bosses, me }: { list: Signup[]; open: boolean; depts: { id: string; name: string }[]; bosses: { id: string; full_name: string }[]; me: string }) {
  const [busy, go] = useTransition(); const toast = useToast(); const run = (fn: () => Promise<Result>) => go(async () => toast(await fn()))
  return (
    <section className="card mb-5 p-4" aria-label="New accounts">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto flex items-center gap-2 font-semibold"><UserPlus size={20} /> New accounts {list.length > 0 && <span className="rounded-full bg-warn-bg px-2 text-sm text-warn">{list.length} waiting</span>}</h2>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={open} disabled={busy} onChange={(e) => { const v = e.target.checked; run(() => setSignupOpen(v)) }} className="size-5" /> Anyone can create an account</label>
      </div>
      <p className="mt-1 text-sm text-muted">New people can log in, but see only a welcome page until you add them. Add only people you know: Calling members can open leads given to them.</p>
      <ul className="divide-y divide-line">{list.map((s) => <Row key={s.id} s={s} depts={depts} bosses={bosses} me={me} busy={busy} run={run} />)}</ul>
    </section>
  )
}
function Row({ s, depts, bosses, me, busy, run }: { s: Signup; depts: { id: string; name: string }[]; bosses: { id: string; full_name: string }[]; me: string; busy: boolean; run: (fn: () => Promise<Result>) => void }) {
  const [dept, setDept] = useState(''); const [boss, setBoss] = useState(me)
  return (
    <li className="py-4 last:pb-0">
      <div className="flex min-w-0 items-center gap-3"><Avatar name={s.full_name} /><div className="min-w-0"><p className="truncate font-semibold">{s.full_name}</p><p className="break-words text-sm text-muted">{showLogin(s.email)}{s.email.includes('@login.') ? '' : ' (email not checked)'}{s.phone && ` · ${showPhone(s.phone)}`} · {ago(s.created_at)}</p></div></div>
      {s.about && <p className="mt-2 break-words text-sm">“{s.about}”</p>}
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
        <select aria-label={`Department for ${s.full_name}`} value={dept} onChange={(e) => setDept(e.target.value)} className={inputClass}><option value="" disabled>Choose department</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select aria-label={`${s.full_name} reports to`} value={boss} onChange={(e) => setBoss(e.target.value)} className={inputClass}>{bosses.map((b) => <option key={b.id} value={b.id}>Reports to {b.full_name}</option>)}</select>
        <button disabled={busy || !dept} onClick={() => run(() => approveSignup(s.id, dept, boss))} className={button('primary')}>Add to team</button>
        <button disabled={busy} onClick={() => { if (confirm(`Decline ${s.full_name}? Their account is deleted.`)) run(() => declineSignup(s.id)) }} className={button('secondary')}>Decline</button>
      </div>
    </li>
  )
}
