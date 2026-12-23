'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { googleDisconnect } from '@/lib/free-actions'
import { saveNoteTaker } from '@/lib/meeting-actions'
import { MSG } from '@/lib/google-msg'
import { shortWhen } from '@/lib/leads'
import type { NoteTaker } from '@/lib/meetings'
import { useToast } from './client'
import { button, inputClass } from './ui'

type NT = NoteTaker & { delete_transcripts?: boolean }
type G = { email: string; connected_at: string; scopes: string } | null

export function NoteTakerSettings({ s, google, googleReady, stored, ready, deletions, msg }: { s: NT; google: G; googleReady: boolean; stored: number; ready: boolean; deletions: { id: number; action: string; entity_name: string; changes: { bytes?: number; why?: string }; created_at: string }[]; msg: string }) {
  const toast = useToast(); const router = useRouter(); const [busy, go] = useTransition(); const [v, setV] = useState(s); const [vocab, setVocab] = useState((s.vocabulary ?? []).join(', '))
  const t = (k: keyof NT, label: string, hint?: string) => (
    <label className="flex min-h-14 items-center justify-between gap-3 py-2"><span><span className="block font-medium">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span>
      <input type="checkbox" checked={Boolean(v[k])} onChange={(e) => setV({ ...v, [k]: e.target.checked })} className="size-6 shrink-0" /></label>)
  return (
    <div className="grid max-w-5xl items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
      {msg && <p className={`rounded-lg p-3 text-sm font-medium lg:col-span-2 ${msg === 'connected' ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{MSG[msg] ?? msg}</p>}
      <section className="card p-5 lg:col-span-2">
        <h2 className="text-lg font-semibold">How it works (₹0)</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li><b>Record:</b> open the meeting in the CRM and tap <b>Record</b>. It uses your microphone, or the sound of the Google Meet tab on a laptop. No bot joins the call.</li>
          <li><b>Or upload</b> a recording or transcript after the meeting.</li>
          <li>Groq’s free AI writes the transcript, notes and proposed tasks. Tasks wait in the Review Queue for your approval.</li>
          <li><b>Free limit:</b> about 2 hours of sound a day for each of its two speech models. If a limit is full, the job waits and continues by itself. It can never charge money.</li>
          <li><b>Privacy:</b> the sound and the transcript are sent to Groq, an outside company. Tell everyone before you record.</li>
        </ul>
        <p className={`mt-3 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${ready ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{ready ? 'Free AI connected' : 'Free AI not connected yet'}</p>
        <Link href="/settings/brain-ai" className="ml-2 text-sm font-semibold text-blue-text underline">Check the AI key</Link>
      </section>

      <section id="google" className="card scroll-mt-20 space-y-3 p-5">
        <h2 className="text-lg font-semibold">Google Calendar + Gmail</h2>
        <p className="text-sm text-muted">Shows your upcoming meetings with Record / Upload buttons, and sends notes from your own Gmail only when you tap Send. Free Gmail sends up to about 500 emails a day.</p>
        {google ? <>
          <p className="text-sm">Connected as <b>{google.email}</b> · {shortWhen(google.connected_at)}</p>
          <button disabled={busy} onClick={() => go(async () => { toast(await googleDisconnect()); router.refresh() })} className={button('secondary', 'sm')}>Disconnect Google</button>
        </> : googleReady ? <a href="/api/google/start" className={button('primary', 'sm')}>Connect Google account</a> : (
          <div className="rounded-lg bg-warn-bg p-3 text-sm text-warn">
            <p className="font-semibold">One-time Google setup needed (free, about 10 minutes)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>console.cloud.google.com → new project “NaukriSala CRM” → enable <b>Google Calendar API</b> (and <b>Gmail API</b> only if you want to email meeting notes).</li>
              <li>OAuth consent screen: External, add your Gmail as a test user, then <b>Publish app</b> (so sign-in does not expire every 7 days). Google shows an “unverified app” notice to you; tap Continue.</li>
              <li>Credentials → OAuth client (Web). Redirect address: <code className="break-all">https://naukrisala-crm.vercel.app/api/google/callback</code></li>
              <li>Put the Client ID and secret into Vercel → naukrisala-crm → Settings → Environment Variables as <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code>, then redeploy. Never in chat.</li>
            </ol>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold">Recordings and retention</h2>
        <label className="block"><span className="mb-1 block font-medium">Delete recordings after (days)</span><input inputMode="numeric" value={v.retention_days ?? 180} onChange={(e) => setV({ ...v, retention_days: Number(e.target.value) || 0 })} className={inputClass + ' max-w-40'} /></label>
        {t('delete_transcripts', 'Also delete the transcript', 'Off: summary, decisions, tasks and transcript stay; only audio is deleted.')}
        <p className="text-sm">Stored now: <b>{(stored / 1024 ** 2).toFixed(0)} MB</b> of about 700 MB free space. One hour is about 14 MB. If the space fills up, the oldest recording is deleted first; its notes stay.</p>
        {deletions.length > 0 && <details><summary className="cursor-pointer text-sm font-semibold">Deletion log ({deletions.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">{deletions.map((d) => <li key={d.id}>{shortWhen(d.created_at)} · {d.entity_name} · {d.action === 'recording_auto_deleted' ? d.changes?.why === 'storage_full' ? 'auto-deleted (space was full)' : 'auto-deleted (old)' : d.action === 'recording_deleted' ? 'deleted by Admin' : 'discarded while recording'}{d.changes?.bytes ? ` · ${(d.changes.bytes / 1024 ** 2).toFixed(1)} MB` : ''}</li>)}</ul></details>}
      </section>

      <section className="card divide-y divide-line px-5">
        <h2 className="py-3 text-lg font-semibold">When to record</h2>
        {t('paused', 'Pause note taker for all meetings', 'The Record button stays off until you turn this off.')}
        {t('external_off', 'Stay off in student / outside calls unless I turn it on')}
        {t('manager_remove', 'Managers can remove the note taker from meetings they organise')}
        {t('manager_send', 'Managers can email notes for meetings they organise')}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold">Spelling</h2>
        <label className="block"><span className="mb-1 block text-sm font-medium">Words the note taker must spell right</span><textarea value={vocab} onChange={(e) => setVocab(e.target.value)} rows={2} className={inputClass + ' h-auto py-2'} /><span className="text-xs text-muted">Separate with commas: course names, team names, NaukriSala terms.</span></label>
      </section>
      {(s.removed_series ?? []).length > 0 && <p className="text-sm lg:col-span-2">Series without note taker: {s.removed_series.join(', ')} (add it back from the meeting page).</p>}
      <button disabled={busy} onClick={() => go(async () => toast(await saveNoteTaker({ paused: v.paused, external_off: v.external_off, manager_remove: v.manager_remove, manager_send: v.manager_send, retention_days: Math.max(7, Number(v.retention_days) || 180), delete_transcripts: Boolean(v.delete_transcripts), vocabulary: vocab.split(',').map((x) => x.trim()).filter(Boolean) })))} className={button() + ' lg:col-span-2'}>Save settings</button>
    </div>
  )
}
