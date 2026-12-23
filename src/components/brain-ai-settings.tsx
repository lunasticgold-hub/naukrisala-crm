'use client'

import { CheckCircle2, CircleAlert, ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { connectAi, saveAiSettings } from '@/lib/brain-actions'
import { ago } from '@/lib/leads'
import { useToast } from './client'
import { button, Field, Input, inputClass } from './ui'

type S = { enabled: boolean; model: string; daily_cap: number; monthly_cap_inr: number; usd_inr: number }
export type Report = { settings: S; month_inr: number; messages: number; tokens: number; people: { name: string; dept: string | null; messages: number; tokens: number; inr: number }[]; departments: { name: string; messages: number; inr: number }[]; recent: { id: string; title: string; name: string; updated_at: string; questions: number; down: number }[] }
const inr = (n: number) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: n < 100 ? 2 : 0 })

export function BrainAiSettings({ r, hasKey, connected, models }: { r: Report; hasKey: boolean; connected: boolean; models: { id: string; label: string; perMsg: number; free: boolean }[] }) {
  const [s, setS] = useState<S>(r.settings); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter(); const [err, setErr] = useState<{ message: string; field?: string } | null>(null)
  const pct = s.monthly_cap_inr ? Math.min(100, Math.round((r.month_inr / r.settings.monthly_cap_inr) * 100)) : 100
  const num = (k: 'daily_cap' | 'monthly_cap_inr' | 'usd_inr') => ({ inputMode: 'numeric' as const, value: String(s[k]), error: err?.field === k ? err.message : undefined, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 }) })
  const free = models.find((m) => m.id === s.model)?.free ?? false, savedFree = models.find((m) => m.id === r.settings.model)?.free ?? false
  const perMsg = (models.find((m) => m.id === s.model)?.perMsg ?? 0) * s.usd_inr
  return (
    <div className="space-y-6">
      <section className="card p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold">{connected ? <><CheckCircle2 size={22} className="text-ok" /> AI answers connected</> : <><CircleAlert size={22} className="text-warn" /> {hasKey ? 'Key found, not switched on yet' : 'Not connected'}</>}</h2>
        {connected ? <p className="mt-1 text-sm text-muted">{r.settings.enabled ? `Brain answers with ${models.find((m) => m.id === r.settings.model)?.label ?? 'AI'}.` : 'AI answers are switched off below. Brain shows search results.'} The key stays on the server and is never shown here.</p> : (
          <>
            <p className="mt-1 text-sm text-muted">Until then Brain works in search-only mode. Nothing else in the CRM depends on it.</p>
            {!hasKey && savedFree && <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
              <li>Open <a className="font-semibold text-blue-text underline" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console.groq.com <ExternalLink size={12} className="inline" /></a>, sign up free (no card), and create an API key named “NaukriSala CRM”. Stay on the Free plan.</li>
              <li>In Groq, open Settings → Data Controls and switch on Zero Data Retention, so Groq keeps nothing.</li>
              <li>Open <a className="font-semibold text-blue-text underline" href="https://vercel.com" target="_blank" rel="noreferrer">Vercel <ExternalLink size={12} className="inline" /></a> → naukrisala-crm → Settings → Environment Variables. Name: <code className="rounded bg-tint px-1">GROQ_API_KEY</code>. Paste the key as the value. Mark it Sensitive, choose Production.</li>
              <li>In Vercel, open Deployments and press Redeploy on the newest one. Then come back here and press the button.</li>
            </ol>}
            {!hasKey && !savedFree && <p className="mt-3 text-sm">Add <code className="rounded bg-tint px-1">ANTHROPIC_API_KEY</code> in Vercel and redeploy, or pick a free model below.</p>}
            {!hasKey && <p className="mt-3 rounded-lg bg-warn-bg p-3 text-sm font-medium text-warn">Paste the key only in Vercel. Never in this CRM, in a chat or on WhatsApp.</p>}
          </>)}
        <button disabled={busy} onClick={() => go(async () => { toast(await connectAi()); router.refresh() })} className={button(connected ? 'secondary' : 'primary', connected ? 'sm' : 'md') + ' mt-4'}>{busy ? 'Checking…' : connected ? 'Test connection' : 'Test key and switch on'}</button>
      </section>

      <section className="card p-5">
        <h2 className="text-lg font-semibold">This month</h2>
        <div className="mt-3 grid grid-cols-3 gap-3">{[['Spent (estimate)', inr(r.month_inr)], ['Messages', r.messages.toLocaleString('en-IN')], ['Tokens', r.tokens.toLocaleString('en-IN')]].map(([l, v]) => <div key={l}><p className="text-xs text-muted sm:text-sm">{l}</p><p className="break-words text-xl font-bold tabular-nums sm:text-2xl">{v}</p></div>)}</div>
        {savedFree ? <p className="mt-3 text-sm text-muted">Free plan: about 100 questions a day per model for the whole team, and short bursts only. Over the limit Brain shows search results. It cannot charge you money.</p> : <><div className="mt-3 h-2 overflow-hidden rounded-full bg-line"><span className={`block h-full rounded-full ${pct >= 100 ? 'bg-bad' : pct >= 80 ? 'bg-warn' : 'bg-blue'}`} style={{ width: `${pct}%` }} /></div>
        <p className="mt-1.5 text-sm text-muted">{pct}% of the {inr(r.settings.monthly_cap_inr)} cap. You get an alert at 80% and at 100%. At 100% Brain switches to search-only.</p></>}
      </section>

      <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); go(async () => { const x = await saveAiSettings(s); setErr(x?.ok ? null : x); if (x?.ok || !x?.field) toast(x); router.refresh() }) }}>
        <h2 className="text-lg font-semibold">Model and limits</h2>
        <label className="flex min-h-11 items-center gap-3 font-medium"><input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} className="size-5" /> AI answers on</label>
        <Field label="Model" hint={free ? 'Free. If this model is busy or its daily limit is over, the other free models answer.' : `Paid. About ${inr(perMsg)} a message.`}><select value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })} className={inputClass}>{models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Messages per person per day" error={err?.field === 'daily_cap' ? err.message : undefined}><Input {...num('daily_cap')} /></Field>
          {!free && <><Field label="Monthly cap (₹)" error={err?.field === 'monthly_cap_inr' ? err.message : undefined}><Input {...num('monthly_cap_inr')} /></Field>
          <Field label="₹ per US dollar" error={err?.field === 'usd_inr' ? err.message : undefined}><Input {...num('usd_inr')} /></Field></>}
        </div>
        {!free && <p className="text-sm text-muted">With this cap and model the team can send roughly {Math.floor(s.monthly_cap_inr / Math.max(perMsg, 0.0001)).toLocaleString('en-IN')} messages a month.</p>}
        <button disabled={busy} className={button() + ' w-full sm:w-auto'}>Save</button>
      </form>

      <section><h2 className="mb-3 text-lg font-semibold">Usage by person</h2>
        {r.people.length ? <ul className="card divide-y divide-line">{r.people.map((p) => <li key={p.name} className="flex items-center gap-3 px-4 py-3"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-muted">{p.dept ?? 'No department'} · {Number(p.tokens).toLocaleString('en-IN')} tokens</span></span><span className="text-sm tabular-nums">{p.messages} msgs</span><b className="w-20 text-right tabular-nums">{inr(p.inr)}</b></li>)}</ul> : <p className="card p-4 text-sm text-muted">No AI messages this month.</p>}
        {r.departments.length > 1 && <><h3 className="mb-2 mt-5 font-semibold">By department</h3><ul className="card divide-y divide-line">{r.departments.map((d) => <li key={d.name} className="flex justify-between gap-3 px-4 py-2.5 text-sm"><span>{d.name}</span><span className="tabular-nums">{d.messages} msgs · <b>{inr(d.inr)}</b></span></li>)}</ul></>}
      </section>
      <section><h2 className="mb-1 text-lg font-semibold">Recent chats</h2><p className="mb-3 text-sm text-muted">For checking quality and cost. The team sees a line under the chat box saying Admin can read chats.</p>
        {r.recent.length ? <ul className="card divide-y divide-line">{r.recent.map((c) => <li key={c.id}><Link href={`/brain/chat?chat=${c.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-tint/60"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.title}</span><span className="text-xs text-muted">{c.name} · {ago(c.updated_at)} · {c.questions} question{c.questions === 1 ? '' : 's'}</span></span>{c.down > 0 && <span className="text-xs font-semibold text-bad">{c.down} not helpful</span>}</Link></li>)}</ul> : <p className="card p-4 text-sm text-muted">No chats yet.</p>}
      </section>
    </div>
  )
}
