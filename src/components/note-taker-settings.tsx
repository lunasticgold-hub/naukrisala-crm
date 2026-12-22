'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { googleDisconnect } from '@/lib/free-actions'
import { saveNoteTaker } from '@/lib/meeting-actions'
import { ago, shortWhen } from '@/lib/leads'
import type { NoteTaker } from '@/lib/meetings'
import { useToast } from './client'
import { button, inputClass } from './ui'

type NT = NoteTaker & { jitsi_url?: string | null; delete_transcripts?: boolean; whisper_model?: string; llm_model?: string; llm_fallback?: 'on' | 'off' }
type G = { email: string; connected_at: string; scopes: string } | null
type Srv = { heartbeat_at: string | null; info: { recordings_bytes?: number; disk_free?: number; disk_total?: number; jitsi_url?: string | null } } | null
const MSG: Record<string, string> = { connected: 'Google connected.', cancelled: 'Google sign-in was cancelled.', expired: 'That sign-in took too long. Try again.', failed: 'Google sign-in failed. Try again.', setup: 'Google sign-in is not set up for this CRM yet (see the steps below).' }
const MODELS: [string, string][] = [['large-v3-turbo', 'Best for Hindi/Hinglish (recommended, ~30–60 min per meeting hour)'], ['medium', 'Faster, a little less accurate (~20–40 min)'], ['small', 'Fastest, for weak computers (~10–15 min, weaker Hindi)']]

export function NoteTakerSettings({ s, google, googleReady, server, deletions, msg }: { s: NT; google: G; googleReady: boolean; server: Srv; deletions: { id: number; action: string; entity_name: string; changes: { bytes?: number }; created_at: string }[]; msg: string }) {
  const toast = useToast(); const router = useRouter(); const [busy, go] = useTransition(); const [v, setV] = useState(s); const [vocab, setVocab] = useState((s.vocabulary ?? []).join(', '))
  const online = Boolean(server?.heartbeat_at && Date.now() - new Date(server.heartbeat_at).getTime() < 180_000)
  const rec = server?.info?.recordings_bytes ?? 0
  const t = (k: keyof NT, label: string, hint?: string) => (
    <label className="flex min-h-14 items-center justify-between gap-3 py-2"><span><span className="block font-medium">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span>
      <input type="checkbox" checked={Boolean(v[k])} onChange={(e) => setV({ ...v, [k]: e.target.checked })} className="size-6 shrink-0" /></label>)
  return (
    <div className="grid max-w-5xl items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
      {msg && <p className={`rounded-lg p-3 text-sm font-medium lg:col-span-2 ${msg === 'connected' ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{MSG[msg] ?? msg}</p>}
      <section className="card p-5 lg:col-span-2">
        <h2 className="text-lg font-semibold">How it works (all free)</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li><b>Team meetings:</b> start them on your own Jitsi room (Meetings → Start team meeting), then tap <b>Record</b>.</li>
          <li><b>Google Meet / Zoom / Teams:</b> no bot joins these (their rules do not allow it). Tap <b>Record</b> on the meeting page (your mic, or the meeting tab’s sound on a laptop), or <b>upload</b> the platform’s recording or transcript. Notes and tasks are made automatically after.</li>
          <li>The free server transcribes with Whisper and writes notes with a local AI model. A 1-hour meeting usually takes <b>30–60 minutes</b>.</li>
        </ul>
        <p className={`mt-3 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${online ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{online ? 'Free server online' : server?.heartbeat_at ? `Free server offline (last seen ${ago(server.heartbeat_at)})` : 'Free server not set up yet'}</p>
        <Link href="/settings/server" className="ml-2 text-sm font-semibold text-blue-text underline">Free server health</Link>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold">Google Calendar + Gmail</h2>
        <p className="text-sm text-muted">Shows your upcoming meetings with Record / Upload buttons, and sends notes from your own Gmail only when you tap Send. Free Gmail sends up to about 500 emails a day.</p>
        {google ? <>
          <p className="text-sm">Connected as <b>{google.email}</b> · {shortWhen(google.connected_at)}</p>
          <button disabled={busy} onClick={() => go(async () => { toast(await googleDisconnect()); router.refresh() })} className={button('secondary', 'sm')}>Disconnect Google</button>
        </> : googleReady ? <a href="/api/google/start" className={button('primary', 'sm')}>Connect Google account</a> : (
          <div className="rounded-lg bg-warn-bg p-3 text-sm text-warn">
            <p className="font-semibold">One-time Google setup needed (free, about 10 minutes)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              <li>console.cloud.google.com → new project “NaukriSala CRM” → enable <b>Gmail API</b> and <b>Google Calendar API</b>.</li>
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
        <p className="text-sm">Stored now: <b>{(rec / 1024 ** 2).toFixed(0)} MB</b> of recordings{server?.info?.disk_free ? `, ${(server.info.disk_free / 1024 ** 3).toFixed(0)} GB free on the server` : ''}. Audio is saved as Opus 32 kbps mono (about 14 MB per hour).</p>
        {deletions.length > 0 && <details><summary className="cursor-pointer text-sm font-semibold">Deletion log ({deletions.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">{deletions.map((d) => <li key={d.id}>{shortWhen(d.created_at)} · {d.entity_name} · {d.action === 'recording_auto_deleted' ? 'auto-deleted (retention)' : d.action === 'recording_deleted' ? 'deleted by Admin' : 'discarded while recording'}{d.changes?.bytes ? ` · ${(d.changes.bytes / 1024 ** 2).toFixed(1)} MB` : ''}</li>)}</ul></details>}
      </section>

      <section className="card divide-y divide-line px-5">
        <h2 className="py-3 text-lg font-semibold">When to record</h2>
        {t('paused', 'Pause note taker for all meetings', 'Recording and Jitsi recording stay off until you turn this off.')}
        {t('external_off', 'Stay off in student / outside calls unless I turn it on')}
        {t('manager_remove', 'Managers can remove the note taker from meetings they organise')}
        {t('manager_send', 'Managers can email notes for meetings they organise')}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold">Transcription and AI notes</h2>
        <label className="block text-sm font-medium">Speech model<select value={v.whisper_model ?? 'large-v3-turbo'} onChange={(e) => setV({ ...v, whisper_model: e.target.value })} className={inputClass + ' mt-1'}>{MODELS.map(([k, l]) => <option key={k} value={k}>{k}: {l}</option>)}</select></label>
        <label className="block text-sm font-medium">Local AI model<select value={v.llm_model ?? 'qwen2.5:7b-instruct'} onChange={(e) => setV({ ...v, llm_model: e.target.value })} className={inputClass + ' mt-1'}>
          <option value="qwen2.5:7b-instruct">qwen2.5:7b-instruct (recommended, needs ~6 GB RAM)</option><option value="llama3.1:8b">llama3.1:8b (similar quality)</option><option value="qwen2.5:3b-instruct">qwen2.5:3b-instruct (for small computers, weaker notes)</option></select></label>
        <label className="flex min-h-12 items-start gap-3 text-sm"><input type="checkbox" checked={v.llm_fallback === 'on'} onChange={(e) => setV({ ...v, llm_fallback: e.target.checked ? 'on' : 'off' })} className="mt-1 size-5 shrink-0" />
          <span><b>Use a free online AI only if the local one fails.</b> Off by default. When on, that meeting’s transcript is sent to the free-tier service set on the server (e.g. Groq or Gemini free tier). Never a paid service.</span></label>
        <label className="block text-sm font-medium">Jitsi address (filled in by the free server)<input value={v.jitsi_url ?? ''} onChange={(e) => setV({ ...v, jitsi_url: e.target.value })} placeholder={server?.info?.jitsi_url ?? 'https://meet.<ip>.sslip.io'} className={inputClass + ' mt-1'} /></label>
        <label className="block"><span className="mb-1 block text-sm font-medium">Words the note taker must spell right</span><textarea value={vocab} onChange={(e) => setVocab(e.target.value)} rows={2} className={inputClass + ' h-auto py-2'} /><span className="text-xs text-muted">Separate with commas: course names, team names, NaukriSala terms.</span></label>
      </section>
      {(s.removed_series ?? []).length > 0 && <p className="text-sm lg:col-span-2">Series without note taker: {s.removed_series.join(', ')} (add it back from the meeting page).</p>}
      <button disabled={busy} onClick={() => go(async () => toast(await saveNoteTaker({ paused: v.paused, external_off: v.external_off, manager_remove: v.manager_remove, manager_send: v.manager_send, retention_days: Math.max(7, Number(v.retention_days) || 180), delete_transcripts: Boolean(v.delete_transcripts), whisper_model: v.whisper_model, llm_model: v.llm_model, llm_fallback: v.llm_fallback ?? 'off', jitsi_url: (v.jitsi_url ?? '').trim() || null, vocabulary: vocab.split(',').map((x) => x.trim()).filter(Boolean) })))} className={button() + ' lg:col-span-2'}>Save settings</button>
    </div>
  )
}
