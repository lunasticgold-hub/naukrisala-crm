'use client'

import { CircleCheck, CircleDashed, RefreshCw, Send, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { saveUpdateSettings, waCheck, waRetry, waSave, waTest } from '@/lib/team-actions'
import { waMarkManual, type waState } from '@/lib/free-actions'
import { WaConnect } from './wa-connect'
import { shortWhen } from '@/lib/leads'
import { showPhone } from '@/lib/format'
import { useToast } from './client'
import { button, inputClass } from './ui'

type S = { provider?: 'self_hosted' | 'cloud_api'; events: Record<string, boolean>; templates: Record<string, string>; meta_templates: Record<string, { name: string }>; quiet_start: string; quiet_end: string; quiet_exempt_admin: boolean; daily_cap: number; dispatch_url: string | null }
type St = { connected?: boolean; number?: string; name?: string; quality?: string; reason?: string; error?: string; checked_at?: string }
type Msg = { id: number; event_type: string; recipient_name: string | null; number: string; body: string; status: string; error: string | null; attempts: number; created_at: string; sent_at: string | null; next_try_at: string }
const EVENTS: [string, string][] = [
  ['daily_update', 'Employee submits a daily update → you'], ['daily_update_edit', 'Daily update edited after submit → you'], ['daily_reminder', 'Daily update reminder → employee'],
  ['daily_missing', 'Daily updates missing list → you'], ['task', 'New task / task approved → assignee'], ['review', 'Task waiting for your review → you'],
  ['review_result', 'Approved / sent back / rejected → person who gave it'], ['proof', 'Proof sent or approved'], ['blocked', 'Task blocked → person who gave it'],
  ['escalation', 'Team tasks overdue → you and managers'], ['lead', 'New lead assigned → caller'], ['meeting_ready', 'Meeting notes ready → you'], ['founder_call', 'Call with you booked / moved / cancelled → you and them'], ['founder_call_reminder', 'Call reminders 1 hour and 10 minutes before → both'], ['founder_call_outcome', 'Call outcome saved or due → both'], ['announcement', 'Pinned announcement → everyone it is for'], ['mention', '@mention in a task comment → that person'], ['blocked_escalation', 'Blocked over 24 hours → managers and you'], ['weekly_summary', 'Monday 9 AM weekly summary → you'], ['goal', 'New goal set → that person'], ['brain', 'Brain page published or edit suggested → department'], ['comment', 'New task comment → assignee and giver'], ['daily_update_team', 'Daily update → caller’s Manager'],
]
const TONE: Record<string, string> = { sent: 'text-blue-text', delivered: 'text-ok', read: 'text-ok', failed: 'text-bad', retry: 'text-warn', queued: 'text-muted', sending: 'text-muted', skipped: 'text-muted' }

export function WhatsAppSettings({ s, status, daily, log, myNumber, myId, project, wa }: { s: S; status: St; daily: { due: string; missing_after: string; notify_edits: boolean }; log: Msg[]; myNumber: string | null; myId: string; project: string; wa: Awaited<ReturnType<typeof waState>> }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [v, setV] = useState(s); const [d, setD] = useState(daily); const [f, setF] = useState('all')
  const run = (fn: () => Promise<{ ok: boolean; message: string } | null>) => go(async () => { toast(await fn()); router.refresh() })
  const shown = log.filter((m) => f === 'all' || m.status === f || (f === 'problems' && ['failed', 'retry'].includes(m.status)))
  const failed = log.filter((m) => m.status === 'failed').length
  return (
    <div className="grid max-w-5xl items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
      <section className="card p-5 lg:col-span-2">
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-line/50 p-1">{([['self_hosted', 'Free: linked WhatsApp'], ['cloud_api', 'Official API (paid by Meta)']] as const).map(([k, l]) => <button key={k} onClick={() => { setV({ ...v, provider: k }); run(() => waSave({ provider: k })) }} aria-pressed={(v.provider ?? 'self_hosted') === k} className={`min-h-10 rounded-lg px-2 text-sm font-semibold ${(v.provider ?? 'self_hosted') === k ? 'bg-surface shadow-card' : 'text-muted'}`}>{l}</button>)}</div>
        {(v.provider ?? 'self_hosted') === 'self_hosted' ? <WaConnect initial={wa} /> : <p className="text-sm">Official API is selected. Set it up below. The free linked WhatsApp is not used.</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4"><span className="mr-auto text-sm">Test goes to your own number: {myNumber ? <b>{showPhone(myNumber)}</b> : <><b>not added yet</b> — <Link href={`/team/${myId}`} className="underline">add it on your profile</Link></>}.</span>
          <button disabled={busy || !status.connected} onClick={() => run(waTest)} className={button('primary', 'sm')}><Send size={16} /> Send test message</button></div>
        {failed > 0 && <p className="mt-3 flex items-center gap-2 rounded-lg bg-bad-bg p-2 text-sm font-medium text-bad"><TriangleAlert size={16} /> {failed} message{failed === 1 ? '' : 's'} failed. The CRM actions still went through; send them by hand from the log below.</p>}
      </section>
      <section id="chats" className="card scroll-mt-20 p-5 lg:col-span-2">
        <h2 className="text-lg font-semibold">Read customer chats from +91 81206 94235 (official way)</h2>
        <p className="mt-1 text-sm text-muted">Until this is connected, use <Link href="/whatsapp" className="font-semibold text-blue-text underline">WhatsApp chats → Paste chat</Link>. Nothing in the CRM can send a message to a customer.</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
          <li><b>Check the phone.</b> It must be the green <b>WhatsApp Business</b> app with a B in the logo, version 2.24.17 or newer, used for at least 7 days. Groups are not shared.</li>
          <li><b>Choose an official Meta partner</b> that offers Coexistence, so the app keeps working. Ask them: monthly fee, any fee for incoming messages, and whether they pass Meta’s events to our address.</li>
          <li><b>Know before you connect:</b> linked devices are logged out once and must be linked again (WhatsApp for Windows is not supported), broadcast lists become read-only, and the app must be opened at least every 13 days.</li>
          <li><b>Old chats:</b> choose not to share history. The CRM ignores old chats even if they are sent.</li>
          <li><b>Address for events:</b> <code className="break-all">{project ? `https://${project}.supabase.co/functions/v1/wa-dispatch` : '(your receiver address)'}</code>. Fields: <b>messages</b> and <b>smb_message_echoes</b>.</li>
          <li><b>Secrets,</b> typed by you only in {project ? <a className="font-semibold underline" target="_blank" rel="noreferrer" href={`https://supabase.com/dashboard/project/${project}/functions/secrets`}>Edge Function Secrets</a> : 'Edge Function Secrets'}: <code>WHATSAPP_VERIFY_TOKEN</code> and <code>WHATSAPP_APP_SECRET</code>. If the partner cannot sign events: <code>WHATSAPP_WEBHOOK_KEY</code>, at least 24 random characters, sent in the header <code>x-crm-key</code>.</li>
        </ol>
      </section>
      <details className="card p-5 lg:col-span-2" open={v.provider === 'cloud_api'}>
        <summary className="mb-3 cursor-pointer font-semibold">Official WhatsApp Business API (optional; Meta charges per message)</summary>
        <div className="flex flex-wrap items-center gap-3">
          {status.connected ? <CircleCheck size={28} className="text-ok" aria-hidden /> : <CircleDashed size={28} className="text-muted" aria-hidden />}
          <div className="mr-auto min-w-0"><p className="text-lg font-semibold">{status.connected ? `Connected as ${status.number}` : 'Not connected'}</p>
            <p className="text-sm text-muted">{status.connected ? `${status.name ?? 'WhatsApp Business'} · official Cloud API${status.quality ? ` · quality ${status.quality}` : ''}` : status.reason === 'error' ? `Error: ${status.error}` : 'This is only for work alerts to your team. In-app notifications work without it.'}{status.checked_at && ` · checked ${shortWhen(status.checked_at)}`}</p></div>
          <button disabled={busy} onClick={() => run(waCheck)} className={button('secondary', 'sm')}><RefreshCw size={16} /> Check connection</button>
        </div>
        {!status.connected && (
          <details className="mt-4 rounded-xl border border-line p-4" open>
            <summary className="cursor-pointer font-semibold">How to connect (about 20 minutes, one time)</summary>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
              <li>Open <b>business.facebook.com</b> → WhatsApp Manager → add a <b>separate</b> number for team alerts and verify it. Do not use +91 81206 94235 here: added this way it would stop working in the app on your phone.</li>
              <li>In <b>developers.facebook.com</b> → your app → WhatsApp → API setup: copy the <b>Phone number ID</b>, and create a <b>permanent access token</b> (System user → Generate token → whatsapp_business_messaging).</li>
              <li>Add them in Supabase, never in chat: {project ? <a className="font-semibold underline" target="_blank" rel="noreferrer" href={`https://supabase.com/dashboard/project/${project}/functions/secrets`}>Edge Function Secrets</a> : 'Edge Function Secrets'} → <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>, plus any long random text as <code>WHATSAPP_VERIFY_TOKEN</code> and your app secret as <code>WHATSAPP_APP_SECRET</code>.</li>
              <li>For delivery ticks: in the Meta app → WhatsApp → Configuration → Webhook URL <code className="break-all">{project ? `https://${project}.supabase.co/functions/v1/wa-dispatch` : '(your sender address)'}</code>, the same verify token, subscribe to <b>messages</b>.</li>
              <li>Messages to people who have not messaged your number in 24 hours need <b>approved templates</b>: create them in WhatsApp Manager, then type their names below.</li>
              <li>Tap <b>Check connection</b>, then <b>Send test message</b>.</li>
            </ol>
            <p className="mt-3 rounded-lg bg-tint p-3 text-xs">Why no QR code? Linking your personal WhatsApp by QR needs a server that stays switched on all the time, and Meta can restrict numbers used this way. The official Cloud API is made for alerts like these and works with this CRM’s hosting. Meta charges a small fee per template message; check Meta’s current WhatsApp pricing for India.</p>
          </details>
        )}
      </details>
      <section className="card divide-y divide-line px-5">
        <h2 className="py-3 text-lg font-semibold">What to send</h2>
        {EVENTS.map(([k, l]) => <label key={k} className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm font-medium">{l}<input type="checkbox" checked={Boolean(v.events?.[k])} onChange={(e) => setV({ ...v, events: { ...v.events, [k]: e.target.checked } })} className="size-5 shrink-0" /></label>)}
      </section>
      <div className="space-y-5">
        <section className="card space-y-3 p-5">
          <h2 className="text-lg font-semibold">Quiet hours and limits</h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium">Quiet from<input type="time" value={v.quiet_start} onChange={(e) => setV({ ...v, quiet_start: e.target.value })} className={inputClass + ' mt-1'} /></label>
            <label className="text-sm font-medium">Until<input type="time" value={v.quiet_end} onChange={(e) => setV({ ...v, quiet_end: e.target.value })} className={inputClass + ' mt-1'} /></label>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" checked={v.quiet_exempt_admin} onChange={(e) => setV({ ...v, quiet_exempt_admin: e.target.checked })} className="size-5" /> Tasks I assign go out even in quiet hours</label>
          <label className="block text-sm font-medium">Most messages per number per day<input inputMode="numeric" value={v.daily_cap} onChange={(e) => setV({ ...v, daily_cap: Number(e.target.value) || 0 })} className={inputClass + ' mt-1 max-w-32'} /></label>
          <p className="text-xs text-muted">At most 1 message per second. No bulk or marketing sends from here.</p>
        </section>
        <section className="card space-y-3 p-5">
          <h2 className="text-lg font-semibold">Message wording</h2>
          {[['task', 'New task'], ['review', 'Review request'], ['daily_update', 'Daily update'], ['default', 'Everything else']].map(([k, l]) => (
            <label key={k} className="block text-sm font-medium">{l}<textarea rows={3} value={v.templates?.[k] ?? ''} onChange={(e) => setV({ ...v, templates: { ...v.templates, [k]: e.target.value } })} className={inputClass + ' mt-1 h-auto py-2 font-mono text-xs'} />
              <span className="mt-1 flex gap-2"><span className="text-xs text-muted">Approved template name:</span><input value={v.meta_templates?.[k]?.name ?? ''} onChange={(e) => setV({ ...v, meta_templates: { ...v.meta_templates, [k]: { name: e.target.value } } })} placeholder="optional" aria-label={`Approved template name for ${l}`} className="h-8 min-w-0 flex-1 rounded border border-line bg-surface px-2 text-xs" /></span></label>))}
          <p className="text-xs text-muted">Use {'{title}'}, {'{body}'} and {'{link}'}. Approved templates get two values: the title line and the CRM link.</p>
        </section>
        <section className="card space-y-3 p-5">
          <h2 className="text-lg font-semibold">Daily update timing</h2>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium">Reminder at<input type="time" value={d.due} onChange={(e) => setD({ ...d, due: e.target.value })} className={inputClass + ' mt-1'} /></label>
            <label className="text-sm font-medium">Missing list at<input type="time" value={d.missing_after} onChange={(e) => setD({ ...d, missing_after: e.target.value })} className={inputClass + ' mt-1'} /></label>
          </div>
          <button disabled={busy} onClick={() => run(() => saveUpdateSettings({ due: d.due, missing_after: d.missing_after }))} className={button('secondary', 'sm')}>Save timing</button>
        </section>
        <button disabled={busy} onClick={() => run(() => waSave({ events: v.events, templates: v.templates, meta_templates: v.meta_templates, quiet_start: v.quiet_start, quiet_end: v.quiet_end, quiet_exempt_admin: v.quiet_exempt_admin, daily_cap: v.daily_cap }))} className={button() + ' w-full'}>Save WhatsApp settings</button>
      </div>

      <section className="lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="mr-auto text-lg font-semibold">Delivery log</h2>
          <select value={f} onChange={(e) => setF(e.target.value)} aria-label="Filter log" className={inputClass + ' w-auto'}><option value="all">All</option><option value="problems">Failed or retrying</option><option value="queued">Waiting</option><option value="sent">Sent</option><option value="delivered">Delivered</option></select></div>
        {!shown.length ? <p className="card p-4 text-sm text-muted">No messages yet.</p> : (
          <ul className="card divide-y divide-line">{shown.map((m) => (
            <li key={m.id} className="flex flex-wrap items-start gap-3 p-3">
              <div className="min-w-0 flex-1"><p className="text-sm"><b>{m.recipient_name ?? showPhone(m.number)}</b> · {m.event_type.replace(/_/g, ' ')} · {shortWhen(m.created_at)}</p>
                <p className="line-clamp-2 whitespace-pre-line break-words text-xs text-muted">{m.body}</p>
                {m.error && <p className="text-xs text-bad">{m.error}</p>}
                {m.status === 'queued' && new Date(m.next_try_at) > new Date() && <p className="text-xs text-muted">Held for quiet hours until {shortWhen(m.next_try_at)}</p>}</div>
              <span className={`text-sm font-semibold capitalize ${TONE[m.status] ?? ''}`}>{m.status}{m.attempts > 1 && ` (${m.attempts} tries)`}</span>
              {['failed', 'skipped'].includes(m.status) && <button disabled={busy} onClick={() => run(() => waRetry(m.id))} className={button('secondary', 'sm')}>Retry</button>}
              {['failed', 'skipped', 'queued', 'retry'].includes(m.status) && <a href={`https://wa.me/${m.number.replace(/\D/g, '')}?text=${encodeURIComponent(m.body)}`} target="_blank" rel="noreferrer" onClick={() => setTimeout(() => run(() => waMarkManual(m.id)), 800)} className={button('secondary', 'sm')}>Send by hand</a>}
            </li>))}</ul>
        )}
      </section>
    </div>
  )
}
