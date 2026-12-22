'use client'

import { Copy, KeyRound } from 'lucide-react'
import { useState, useTransition } from 'react'
import { newWorkerKey } from '@/lib/free-actions'
import { ago } from '@/lib/leads'
import { useToast } from './client'
import { button } from './ui'

type St = { heartbeat_at: string | null; version: string | null; base_url: string | null; wa_status: string; wa_number: string | null
  info: { disk_total?: number; disk_free?: number; recordings_bytes?: number; ollama?: boolean; jitsi_url?: string | null; busy?: string | null; last_job_at?: string | null; stub?: boolean } } | null
const gb = (b = 0) => (b / 1024 ** 3).toFixed(1) + ' GB', mb = (b = 0) => (b / 1024 ** 2).toFixed(0) + ' MB'
const README = 'https://github.com/lunasticgold-hub/naukrisala-crm/blob/main/README.md#free-server-setup'

export function ServerHealth({ st, hasKey, jobs, waWaiting }: { st: St; hasKey: boolean; jobs: { status: string; finished_at: string | null; error: string | null }[]; waWaiting: number }) {
  const toast = useToast(); const [busy, go] = useTransition(); const [key, setKey] = useState(''); const [made, setMade] = useState(hasKey)
  const online = Boolean(st?.heartbeat_at && Date.now() - new Date(st.heartbeat_at).getTime() < 180_000)
  const i = st?.info ?? {}
  const queued = jobs.filter((j) => j.status === 'queued' || j.status === 'processing').length
  const lastDone = jobs.find((j) => j.status === 'done')
  const failed = jobs.filter((j) => j.status === 'failed').length
  const used = (i.disk_total ?? 0) - (i.disk_free ?? 0), pct = i.disk_total ? Math.round((used / i.disk_total) * 100) : 0
  const Row = ({ l, ok, v }: { l: string; ok: boolean | null; v: string }) => (
    <li className="flex items-center gap-3 py-3"><span className={`size-3 shrink-0 rounded-full ${ok === null ? 'bg-zinc-400' : ok ? 'bg-ok' : 'bg-bad'}`} aria-hidden /><span className="w-28 shrink-0 font-medium sm:w-36">{l}</span><span className="min-w-0 text-sm text-muted [overflow-wrap:anywhere]">{v}</span></li>)
  return (
    <div className="grid max-w-5xl items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
      <section className="card p-5 lg:col-span-2">
        <p className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold ${online ? 'bg-ok-bg text-ok' : st?.heartbeat_at ? 'bg-bad-bg text-bad' : 'bg-warn-bg text-warn'}`}>{online ? 'Online' : st?.heartbeat_at ? `Offline since ${ago(st.heartbeat_at)}` : 'Not set up yet'}</p>
        {i.stub && <p className="mt-2 text-sm font-semibold text-warn">Test mode: transcription and AI are fake on this server.</p>}
        <ul className="mt-2 divide-y divide-line">
          <Row l="WhatsApp" ok={st?.wa_status === 'connected' ? true : online ? false : null} v={st?.wa_status === 'connected' ? `Connected ${st.wa_number ?? ''}${waWaiting ? ` · ${waWaiting} waiting` : ''}` : `${st?.wa_status ?? 'offline'}${waWaiting ? ` · ${waWaiting} messages waiting (use tap-to-send in Settings → WhatsApp)` : ''}`} />
          <Row l="Transcription" ok={online ? failed === 0 || !!lastDone : null} v={`${queued} in queue${i.busy ? ' (working now)' : ''} · last done ${lastDone?.finished_at ? ago(lastDone.finished_at) : 'never'}${failed ? ` · ${failed} failed` : ''}`} />
          <Row l="Local AI (Ollama)" ok={online ? Boolean(i.ollama) : null} v={i.ollama ? 'Ready' : online ? 'Not answering: notes will wait and retry' : '—'} />
          <Row l="Jitsi meetings" ok={i.jitsi_url ? true : null} v={i.jitsi_url ?? 'Not set up'} />
          <Row l="Disk" ok={online ? pct < 90 : null} v={i.disk_total ? `${gb(used)} of ${gb(i.disk_total)} used (${pct}%) · recordings ${mb(i.recordings_bytes)}` : '—'} />
          <Row l="Address" ok={st?.base_url ? true : null} v={st?.base_url ?? '—'} />
        </ul>
        {i.disk_total && <div className="mt-2 h-2 overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full ${pct > 90 ? 'bg-bad' : 'bg-blue'}`} style={{ width: `${pct}%` }} /></div>}
        {st?.heartbeat_at && <p className="mt-2 text-xs text-muted">Last check-in {ago(st.heartbeat_at)} · version {st.version}. You get an alert if it is offline for more than 15 minutes.</p>}
      </section>
      <section className="card p-5">
        <h2 className="text-lg font-semibold">Set it up (one time, about 30 minutes)</h2>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm">
          <li>Make the server key below. Copy it; it is shown once.</li>
          <li>Create a free <b>Oracle Cloud Always Free</b> account and an Ubuntu ARM VM (4 cores, 24 GB). No monthly charge. Any always-on computer with Docker also works.</li>
          <li>On the VM run <code>bash worker/deploy/setup.sh</code> from this project. Paste the key when asked, on the server only.</li>
          <li>Wait for <b>Online</b> above, then connect WhatsApp in Settings → WhatsApp.</li>
        </ol>
        <a href={README} target="_blank" rel="noreferrer" className={button('secondary', 'sm') + ' mt-3'}>Step-by-step guide</a>
        <div className="mt-4 border-t border-line pt-4">
          {key ? <div className="rounded-lg bg-warn-bg p-3"><p className="mb-2 text-sm font-semibold text-warn">Paste this on the free server only. Never in chat or WhatsApp.</p>
            <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded bg-surface p-2 text-xs">{key}</code><button onClick={() => { navigator.clipboard.writeText(key); toast({ ok: true, message: 'Key copied.' }) }} className={button('secondary', 'sm')}><Copy size={16} /> Copy</button></div></div>
            : <p className="text-sm">{made ? 'A server key is active.' : 'No server key yet.'}</p>}
          <button disabled={busy} onClick={() => { if (made && !confirm('Make a new key? The free server stops working until you put the new key in its .env file and restart it.')) return; go(async () => { const r = await newWorkerKey(); if (r?.ok) { setKey(String(r.data)); setMade(true) } else toast(r) }) }} className={button(made ? 'secondary' : 'primary', 'sm') + ' mt-3'}><KeyRound size={16} /> {made ? 'Make a new key' : 'Make server key'}</button>
        </div>
      </section>
      <section className="card p-5">
        <h2 className="text-lg font-semibold">Cost and limits, in plain words</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
          <li><b>₹0 a month.</b> Oracle Always Free, Supabase and Vercel free plans, Google free API limits, open-source software.</li>
          <li>Transcribing on the free server is slower than paid services: <b>usually 30–60 minutes for a 1-hour meeting</b>. Notes arrive after that; nothing is lost if it is slow.</li>
          <li>AI notes come from a free local model. They are good, not perfect: you can edit them, and every task waits for your approval.</li>
          <li>WhatsApp alerts use your own linked WhatsApp. Low volume and internal only; use a separate number if you can.</li>
          <li>Recordings are kept on the free server’s disk and deleted after the days you set in Settings → Note taker.</li>
          <li>If the server is down, the CRM keeps working: alerts stay in the app and can be sent by hand with one tap.</li>
        </ul>
      </section>
    </div>
  )
}
