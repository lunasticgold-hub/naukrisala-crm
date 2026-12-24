'use client'

import { KeyRound, Pencil, Plus, UserCheck, UserX } from 'lucide-react'
import { useEffect, useState, useTransition } from 'react'
import { addMember, allowJobAlerts, editMember, resetMemberPassword, setMemberActive } from '@/lib/actions'
import { ROLE_LABEL, type Member, type Result, type Role } from '@/lib/types'
import { showLogin } from '@/lib/format'
import { useForm } from '@/lib/use-form'
import { PasswordInput, SecretSheet, Sheet, Submit, useToast } from './client'
import { button, Field, Input, inputClass } from './ui'

type Boss = Pick<Member, 'id' | 'full_name' | 'role' | 'is_active'>
type Secret = NonNullable<NonNullable<Result>['secret']>
const HELP: Record<Role, string> = {
  admin: 'Sees and controls everything.',
  manager: 'Sees and assigns work to their own team.',
  caller: 'Sees only their own leads and tasks.',
}

function MemberForm({ member, bosses, onDone }: { member?: Member; bosses: Boss[]; onDone: (r: Result) => void }) {
  const { r, run, err, was } = useForm(member ? editMember : addMember)
  const [role, setRole] = useState<Role>(member?.role ?? 'caller')
  const allowed = bosses.filter((b) => b.is_active && b.id !== member?.id && (role === 'caller' ? b.role !== 'caller' : b.role === 'admin'))
  const [boss, setBoss] = useState(member?.manager_id ?? '')
  const bossValue = allowed.some((b) => b.id === boss) ? boss : allowed.length === 1 ? allowed[0].id : ''
  useEffect(() => { if (r?.ok) onDone(r) }, [r])
  const targets = [['calls', 'Calls', member ? member.daily_call_target : 40], ['connects', 'Connects', member ? member.daily_connect_target : 15], ['demos', 'Demos', member ? member.daily_demo_target : 3], ['tasks', 'Tasks', member ? member.daily_task_target : 10]] as const
  const badTarget = targets.map(([k]) => err(k)).find(Boolean)

  return (
    <form action={run} noValidate className="space-y-4">
      {member && <input type="hidden" name="id" value={member.id} />}
      {r && !r.ok && !r.field && <p role="alert" className="rounded-lg bg-bad-bg p-3 text-sm font-medium text-bad">{r.message}</p>}
      <Field label="Full name" error={err('full_name')}><Input name="full_name" autoComplete="off" defaultValue={was('full_name', member?.full_name)} error={err('full_name')} /></Field>
      <Field label="Username or email (optional)" hint="Type a username like tanisha, or their email. Leave blank and their first name is used. Only an email allows Forgot password by email." error={err('email')}><Input name="email" type="text" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" defaultValue={was('email', member ? showLogin(member.email) : '')} error={err('email')} /></Field>
      <Field label="Mobile (optional)" error={err('phone')}><Input name="phone" type="tel" inputMode="tel" autoComplete="off" placeholder="98765 43210" defaultValue={was('phone', member?.phone)} error={err('phone')} /></Field>
      {!member && (
        <Field label="Password (optional)" hint="Set their password yourself, or leave blank for an automatic one they change at first login." error={err('new_password')}>
          <PasswordInput name="new_password" autoComplete="new-password" error={err('new_password')} />
        </Field>
      )}
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Role</legend>
        <input type="hidden" name="role" value={role} />
        <div className="grid grid-cols-3 gap-2">
          {(['caller', 'manager', 'admin'] as Role[]).map((x) => (
            <button type="button" key={x} aria-pressed={role === x} onClick={() => setRole(x)} className={`h-12 rounded-[10px] border text-sm font-semibold ${role === x ? 'border-blue bg-blue text-on-blue' : 'border-line hover:bg-tint'}`}>{ROLE_LABEL[x]}</button>
          ))}
        </div>
        <p className="mt-1.5 text-sm text-muted">{HELP[role]}</p>
      </fieldset>
      {role !== 'admin' && (
        <Field label="Reports to" error={err('manager_id')}>
          <select name="manager_id" value={bossValue} onChange={(e) => setBoss(e.target.value)} aria-invalid={err('manager_id') ? true : undefined} className={inputClass}>
            <option value="" disabled>Choose a person</option>
            {allowed.map((b) => <option key={b.id} value={b.id}>{b.full_name} ({ROLE_LABEL[b.role]})</option>)}
          </select>
        </Field>
      )}
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Daily targets (optional)</legend>
        <div className="grid grid-cols-4 gap-2">
          {targets.map(([k, l, v]) => <label key={k} className="block min-w-0"><Input name={k} inputMode="numeric" placeholder="None" defaultValue={was(k, v)} error={err(k)} /><span className="mt-1 block text-center text-xs text-muted">{l}</span></label>)}
        </div>
        {badTarget && <p role="alert" className="shake mt-1.5 text-sm font-medium text-bad">{badTarget}</p>}
      </fieldset>
      <Submit className="w-full">{member ? 'Save changes' : 'Add member'}</Submit>
    </form>
  )
}

export function AddMember({ bosses, open: start = false }: { bosses: Boss[]; open?: boolean }) {
  const [open, setOpen] = useState(start)
  const [secret, setSecret] = useState<Secret>()
  useEffect(() => {
    if (start) { setOpen(true); history.replaceState(null, '', '/settings/users') }
  }, [start])
  return (
    <>
      <button onClick={() => setOpen(true)} className={button('primary', 'sm')}><Plus size={18} /> Add member</button>
      {open && <Sheet title="Add team member" onClose={() => setOpen(false)}><MemberForm bosses={bosses} onDone={(r) => { setOpen(false); setSecret(r?.secret) }} /></Sheet>}
      {secret && <SecretSheet secret={secret} onClose={() => setSecret(undefined)} />}
    </>
  )
}

export function MemberActions({ member, bosses, isMe, compact = false }: { member: Member; bosses: Boss[]; isMe: boolean; compact?: boolean }) {
  const toast = useToast()
  const [open, setOpen] = useState<'edit' | 'reset' | 'active'>()
  const [secret, setSecret] = useState<Secret>()
  const [busy, start] = useTransition()
  const run = (fn: () => Promise<Result>) => start(async () => {
    const r = await fn()
    setOpen(undefined)
    if (r?.secret) setSecret(r.secret)
    else toast(r)
  })
  const first = member.full_name.split(' ')[0]
  const icon = (label: string, Icon: typeof Pencil, onClick: () => void, bad = false) =>
    compact
      ? <button onClick={onClick} aria-label={`${label}: ${member.full_name}`} title={label} className={`flex size-11 items-center justify-center rounded-lg hover:bg-tint ${bad ? 'text-bad' : 'text-ink/80'}`}><Icon size={19} strokeWidth={1.8} /></button>
      : <button onClick={onClick} className={button(bad ? 'danger' : 'secondary', 'sm')}><Icon size={18} strokeWidth={1.8} /> {label}</button>
  return (
    <div className={compact ? 'flex justify-end' : 'flex flex-wrap gap-2'}>
      {icon('Edit', Pencil, () => setOpen('edit'))}
      {!isMe && member.is_active && icon('Get login', KeyRound, () => setOpen('reset'))}
      {!isMe && (member.is_active ? icon('Deactivate', UserX, () => setOpen('active'), true) : icon('Reactivate', UserCheck, () => run(() => setMemberActive(member.id, true))))}
      {open === 'edit' && <Sheet title={`Edit ${member.full_name}`} onClose={() => setOpen(undefined)}>{member.is_active && <label className="mb-5 flex min-h-14 items-center gap-3 rounded-xl border border-line px-4 py-2"><span className="min-w-0 flex-1"><span className="block font-medium">Can send job alerts</span><span className="block text-sm text-muted">Opens Job Alerts with subscribers’ names and numbers.</span></span><input type="checkbox" role="switch" checked={member.can_send_job_alerts} disabled={busy} onChange={(e) => { const on = e.target.checked; start(async () => toast(await allowJobAlerts(member.id, on))) }} className="size-6 shrink-0" /></label>}<MemberForm member={member} bosses={bosses} onDone={(r) => { setOpen(undefined); toast(r) }} /></Sheet>}
      {open === 'reset' && (
        <Sheet title={`Get ${first}'s login`} onClose={() => setOpen(undefined)} locked={busy}>
          <form onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get('new_password') ?? ''); run(() => resetMemberPassword(member.id, v)) }} className="space-y-4">
            <p>Old passwords cannot be shown again, so this sets a new one for {first}. The old one stops working straight away. Then tap Copy login to copy the username and password.</p>
            <Field label="New password (optional)" hint="Type one yourself, or leave blank for an automatic one they change at first login.">
              <PasswordInput name="new_password" autoComplete="new-password" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" disabled={busy} onClick={() => setOpen(undefined)} className={button('secondary')}>Cancel</button>
              <button disabled={busy} className={button()}>{busy ? 'Please wait...' : 'Get login to share'}</button>
            </div>
          </form>
        </Sheet>
      )}
      {open === 'active' && (
        <Confirm danger title={`Deactivate ${member.full_name}?`} text="They lose access straight away. All their history stays, and you can reactivate them any time." label="Deactivate" busy={busy} onYes={() => run(() => setMemberActive(member.id, false))} onNo={() => setOpen(undefined)} />
      )}
      {secret && <SecretSheet secret={secret} onClose={() => setSecret(undefined)} />}
    </div>
  )
}

export function Confirm({ title, text, label, danger = false, busy, onYes, onNo }: { title: string; text: string; label: string; danger?: boolean; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Sheet title={title} onClose={onNo} locked={busy}>
      <p>{text}</p>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button type="button" disabled={busy} onClick={onNo} className={button('secondary')}>Cancel</button>
        <button type="button" disabled={busy} onClick={onYes} className={button(danger ? 'danger' : 'primary')}>{busy ? 'Please wait...' : label}</button>
      </div>
    </Sheet>
  )
}
