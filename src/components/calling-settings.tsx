'use client'

import { useState, useTransition } from 'react'
import { saveLeadRules, saveScript, saveTemplate } from '@/lib/lead-actions'
import type { Template } from '@/lib/leads'
import { useToast } from './client'
import { button, Field, inputClass } from './ui'

export function CallingSettings({ templates, script, autoAssign, rules }: { templates: Template[]; script: string; autoAssign: boolean; rules: { sla_minutes?: number; no_answer_limit?: number } }) {
  const toast = useToast(); const [busy, start] = useTransition()
  const [auto, setAuto] = useState(autoAssign); const [sla, setSla] = useState(rules.sla_minutes ?? 30); const [na, setNa] = useState(rules.no_answer_limit ?? 8)
  const [text, setText] = useState(script)
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="card space-y-4 p-5">
        <h2 className="text-lg font-semibold">Lead rules</h2>
        <label className="flex items-center gap-3 font-medium"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="size-5" /> Give new leads to callers automatically (round-robin)</label>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First call within (minutes)"><input inputMode="numeric" value={sla} onChange={(e) => setSla(Number(e.target.value) || 0)} className={inputClass} /></Field>
          <Field label="On hold after no-answers"><input inputMode="numeric" value={na} onChange={(e) => setNa(Number(e.target.value) || 0)} className={inputClass} /></Field>
        </div>
        <button disabled={busy} onClick={() => start(async () => toast(await saveLeadRules({ auto_assign: auto, sla, noAnswer: na })))} className={button()}>Save rules</button>
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold">Caller script</h2>
        <p className="text-sm text-muted">{'{name}, {caller}, {course}, {date}'} fill in by themselves.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={14} className={inputClass + ' h-auto py-2 text-sm'} aria-label="Caller script" />
        <button disabled={busy} onClick={() => start(async () => toast(await saveScript(text)))} className={button()}>Save script</button>
      </section>
      <section className="space-y-3 lg:col-span-2">
        <h2 className="text-lg font-semibold">WhatsApp messages</h2>
        <div className="grid gap-3 lg:grid-cols-2">{templates.map((t) => <TemplateBox key={t.key} t={t} />)}</div>
      </section>
    </div>
  )
}
function TemplateBox({ t }: { t: Template }) {
  const [body, setBody] = useState(t.body); const [busy, start] = useTransition(); const toast = useToast()
  return (
    <div className="card p-4">
      <h3 className="mb-2 font-semibold">{t.name}</h3>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} aria-label={t.name} className={inputClass + ' h-auto py-2 text-sm'} />
      <button disabled={busy || body === t.body} onClick={() => start(async () => toast(await saveTemplate(t.key, body)))} className={button('secondary', 'sm') + ' mt-2'}>Save</button>
    </div>
  )
}
