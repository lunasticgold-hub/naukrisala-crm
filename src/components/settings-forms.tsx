'use client'

import { useEffect, useState, useTransition } from 'react'
import { addSampleData, clearSampleData, saveProfile, saveWorkingHours } from '@/lib/actions'
import { sampleLeads } from '@/lib/lead-actions'
import type { Member, Result, WorkingHours } from '@/lib/types'
import { useForm } from '@/lib/use-form'
import { SecretSheet, Submit, useToast } from './client'
import { Confirm } from './member-admin'
import { button, Field, Input } from './ui'

function useSaved(action: (r: Result, f: FormData) => Promise<Result>) {
  const form = useForm(action)
  const { r } = form
  const toast = useToast()
  useEffect(() => { if (r && (r.ok || !r.field)) toast(r) }, [r, toast])
  return form
}

export function ProfileForm({ me }: { me: Member }) {
  const { run, err, was } = useSaved(saveProfile)
  return (
    <form action={run} noValidate className="space-y-4">
      <Field label="Full name" error={err('full_name')}><Input name="full_name" autoComplete="name" defaultValue={was('full_name', me.full_name)} error={err('full_name')} /></Field>
      <Field label="Mobile" error={err('phone')}><Input name="phone" type="tel" autoComplete="tel" defaultValue={was('phone', me.phone)} error={err('phone')} /></Field>
      <Field label="Login email" hint="Only an Admin can change this."><Input value={me.email} readOnly disabled /></Field>
      <Submit className="w-full sm:w-auto">Save profile</Submit>
    </form>
  )
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function WorkingHoursForm({ value }: { value: WorkingHours }) {
  const { run, err, was } = useSaved(saveWorkingHours)
  const [days, setDays] = useState(value.days)
  return (
    <form action={run} noValidate className="space-y-5">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Working days</legend>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
          {DAYS.map((d, i) => {
            const on = days.includes(i + 1)
            return (
              <button type="button" key={d} aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== i + 1) : [...days, i + 1])} className={`h-12 rounded-[10px] border text-sm font-semibold ${on ? 'border-blue bg-blue text-on-blue' : 'border-line hover:bg-tint'}`}>
                {d}{on && <input type="hidden" name="days" value={i + 1} />}
              </button>
            )
          })}
        </div>
        {err('days') && <p role="alert" className="shake mt-1.5 text-sm font-medium text-bad">{err('days')}</p>}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Opens at"><Input name="start" type="time" defaultValue={was('start', value.start)} /></Field>
        <Field label="Closes at" error={err('end')}><Input name="end" type="time" defaultValue={was('end', value.end)} error={err('end')} /></Field>
      </div>
      <Submit className="w-full sm:w-auto">Save working hours</Submit>
    </form>
  )
}

export function SampleLeads({ count }: { count: number }) {
  const toast = useToast(); const [busy, start] = useTransition()
  return count
    ? <button disabled={busy} onClick={() => start(async () => toast(await sampleLeads(false)))} className={button('danger') + ' w-full sm:w-auto'}>{busy ? 'Removing...' : `Remove ${count} sample leads`}</button>
    : <button disabled={busy} onClick={() => start(async () => toast(await sampleLeads(true)))} className={button() + ' w-full sm:w-auto'}>{busy ? 'Adding...' : 'Add 15 sample leads'}</button>
}

export function SampleData({ count }: { count: number }) {
  const toast = useToast()
  const [busy, start] = useTransition()
  const [asking, setAsking] = useState(false)
  const [secret, setSecret] = useState<NonNullable<NonNullable<Result>['secret']>>()
  const run = (fn: () => Promise<Result>) => start(async () => {
    const r = await fn()
    setAsking(false)
    if (r?.secret) setSecret(r.secret)
    else toast(r)
  })
  return (
    <>
      {count
        ? <button disabled={busy} onClick={() => setAsking(true)} className={button('danger') + ' w-full sm:w-auto'}>Clear sample data</button>
        : <button disabled={busy} onClick={() => run(addSampleData)} className={button() + ' w-full sm:w-auto'}>{busy ? 'Adding...' : 'Add sample users'}</button>}
      {asking && <Confirm danger title="Clear sample data?" text={`This removes ${count} sample users. Real team members are not touched.`} label="Clear" busy={busy} onYes={() => run(clearSampleData)} onNo={() => setAsking(false)} />}
      {secret && <SecretSheet secret={secret} onClose={() => setSecret(undefined)} />}
    </>
  )
}
