'use client'

import { Check, CircleCheck, ExternalLink, LoaderCircle, Pause, Play, RefreshCw, TriangleAlert, Unplug } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { showPhone } from '@/lib/format'
import { ago, shortWhen } from '@/lib/leads'
import type { Result } from '@/lib/types'
import { STATE, WHY, type Conn } from '@/lib/wa-connect'
import { waCheckConnection, waDisconnect, waEnd, waFinish, waPartner, waSet, waStart, type Setup } from '@/lib/wa-connect-actions'
import { Sheet, useToast } from './client'
import { button, Pill } from './ui'

type FB = { init: (o: object) => void; login: (cb: (r: { authResponse?: { code?: string } | null }) => void, o: object) => void }
declare global { interface Window { FB?: FB; fbAsyncInit?: () => void } }
/** Meta's own setup window. Loaded only when an Admin opens the setup. */
function loadMeta(appId: string): Promise<FB> {
  const init = (f: FB) => { f.init({ appId, autoLogAppEvents: false, xfbml: false, cookie: false, version: 'v25.0' }); return f }
  if (window.FB) return Promise.resolve(init(window.FB))
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('sdk')), 15000); window.fbAsyncInit = () => { clearTimeout(t); ok(init(window.FB!)) }
    const s = document.createElement('script'); s.src = 'https://connect.facebook.net/en_US/sdk.js'; s.async = true; s.crossOrigin = 'anonymous'; s.onerror = () => { clearTimeout(t); s.remove(); no(new Error('sdk')) }; document.head.append(s)
  })
}
const fromMeta = (o: string) => { try { const h = new URL(o); return h.protocol === 'https:' && (h.hostname === 'facebook.com' || h.hostname.endsWith('.facebook.com')) } catch { return false } }
const CHANGES = ['The WhatsApp Business app keeps working on the phone. You still send every reply there.', 'WhatsApp Web and other linked devices are logged out once. Link them again after. WhatsApp for Windows and watches cannot be used.', 'Broadcast lists become read-only. Disappearing messages, view-once and live location stop in one-to-one chats.', 'Group chats do not come to the CRM.', 'Open the app on the phone at least once every 13 days, or Meta ends the connection.', 'Reading chats and replying from the app is free at Meta. Meta charges only for messages sent through its API, and this CRM sends none.']

function Problem({ code, got }: { code: string; got?: string | null }) {
  const w = WHY[code] ?? WHY.save_failed
  return <div role="alert" className="flex gap-3 rounded-xl bg-bad-bg p-4 text-sm"><TriangleAlert size={20} className="mt-0.5 shrink-0 text-bad" /><div><p className="font-semibold text-bad">{w.what}{got && ` (${got})`}</p><p className="mt-1">{w.next}</p></div></div>
}

export function WaSetup({ conn, setup, project }: { conn: Conn; setup: Setup | null; project: string }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [sheet, setSheet] = useState(false); const [off, setOff] = useState(false); const [fail, setFail] = useState<{ code: string; got?: string | null } | null>(null)
  const run = (fn: () => Promise<Result>) => go(async () => { setFail(null); toast(await fn()); router.refresh() })
  const s = conn.state, live = s === 'awaiting_test' || s === 'connected' || s === 'needs_attention', can = Boolean(setup?.app_id)
  useEffect(() => { if (s !== 'awaiting_test') return; const t = setInterval(() => { if (!document.hidden) router.refresh() }, 5000); return () => clearInterval(t) }, [s, router])
  const last = conn.attempt && !live && conn.attempt.reason && ['failed', 'cancelled', 'expired'].includes(conn.attempt.status) ? conn.attempt.reason : conn.attempt?.status === 'expired' && !live ? 'expired' : null
  const shown = fail ?? (s === 'needs_attention' && conn.error ? { code: conn.error } : last ? { code: last } : null)
  return (
    <div className="max-w-3xl space-y-5">
      <section className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto"><p className="text-xl font-bold tracking-tight">{showPhone(conn.number)}</p>{conn.name && <p className="text-sm text-muted">{conn.name}</p>}</div>
          <Pill tone={STATE[s].tone}>{STATE[s].label}</Pill>{conn.paused && <Pill tone="amber">Paused</Pill>}
        </div>
        {shown && <Problem {...shown} />}
        {!setup && !fail && <Problem code="server_unreachable" />}
        {s === 'not_connected' && <p className="text-sm">Open WhatsApp Business on the phone that uses <b>{showPhone(conn.number)}</b>. Scan the QR code if prompted, or follow the verification steps shown.</p>}
        {s === 'in_progress' && <p className="text-sm">A setup was started{conn.attempt && ` ${ago(conn.attempt.at)}`}. If the Meta window is closed, start again. The old setup is replaced.</p>}
        {s === 'awaiting_test' && <Test number={conn.number} />}
        {s === 'connected' && <p className="flex items-start gap-2 text-sm"><CircleCheck size={18} className="mt-0.5 shrink-0 text-ok" /><span>A real message reached the CRM on {shortWhen(conn.first_event!)}. Last message received {conn.last_event ? ago(conn.last_event) : 'never'}. A quiet inbox is normal when nobody writes. If you are not sure, press Check connection.</span></p>}
        {conn.paused && <p className="rounded-xl bg-warn-bg p-3 text-sm font-medium text-warn">Paused. Messages that arrive now stay in WhatsApp and are not saved in the CRM, also not later.</p>}
        <div className="flex flex-wrap gap-2">
          {(s === 'not_connected' || s === 'in_progress' || s === 'needs_attention') && <button disabled={busy || !can} onClick={() => { setFail(null); setSheet(true) }} className={button('primary')}>{s === 'needs_attention' ? 'Reconnect' : s === 'in_progress' ? 'Start again' : 'Connect WhatsApp'}</button>}
          {live && <button disabled={busy} onClick={() => run(waCheckConnection)} className={button(s === 'connected' ? 'primary' : 'secondary')}>{busy ? <LoaderCircle size={18} className="animate-spin" /> : <RefreshCw size={18} />} Check connection</button>}
          {s === 'awaiting_test' && <button disabled={busy || !can} onClick={() => setSheet(true)} className={button('ghost')}>Start setup again</button>}
          {live && <button disabled={busy} onClick={() => run(() => waSet({ paused: !conn.paused }))} className={button('secondary')}>{conn.paused ? <><Play size={18} /> Receive again</> : <><Pause size={18} /> Pause</>}</button>}
          {live && <button disabled={busy} onClick={() => setOff(true)} className={button('ghost') + ' !text-bad'}><Unplug size={18} /> Disconnect</button>}
        </div>
        {!can && !live && setup && <p className="text-sm font-medium text-warn">The button works after the steps below are finished. Until then, use Paste chat.</p>}
        {conn.checked_at && live && <p className="text-xs text-muted">Checked {ago(conn.checked_at)}{conn.by && ` · set up by ${conn.by}`}{conn.onboarded_at && ` on ${shortWhen(conn.onboarded_at)}`}</p>}
      </section>

      {live && <section className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold">New enquiries</h2>
        {([['review', 'Staff confirm each new lead', 'Clear enquiries wait in Needs review. Start with this and compare for some days.'], ['auto', 'Clear enquiries become leads by themselves', 'Unclear ones still wait in Needs review. New leads are unassigned, so only you see them.']] as const).map(([k, l, h]) => <label key={k} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 has-[:checked]:border-blue has-[:checked]:bg-tint"><input type="radio" name="mode" checked={conn.lead_mode === k} disabled={busy} onChange={() => run(() => waSet({ lead_mode: k }))} className="mt-0.5 size-5 shrink-0" /><span className="text-sm"><b className="block">{l}</b><span className="text-muted">{h}</span></span></label>)}
      </section>}

      {!can && !live && <FirstTime setup={setup} project={project} busy={busy} onPartner={() => go(async () => { const r = await waPartner(); setFail(r.ok ? null : { code: r.code ?? 'save_failed' }); router.refresh() })} />}

      <section className="card p-5"><h2 className="text-lg font-semibold">What changes when you connect</h2><ul className="mt-3 space-y-2 text-sm">{CHANGES.map((x) => <li key={x} className="flex gap-2"><Check size={18} className="mt-0.5 shrink-0 text-blue-text" />{x}</li>)}</ul></section>

      {sheet && setup?.app_id && <Connect setup={setup} number={conn.number} onClose={() => { setSheet(false); router.refresh() }} onEnd={(f) => { setSheet(false); setFail(f); router.refresh() }} />}
      {off && <Sheet title="Disconnect WhatsApp" onClose={() => setOff(false)}><div className="space-y-4 text-sm">
        <ul className="list-disc space-y-2 pl-5"><li>New WhatsApp messages stop coming to the CRM. They stay on the phone.</li><li>Messages that arrive while it is disconnected are not added later.</li><li>Chats, leads and corrections already in the CRM stay.</li><li>The WhatsApp Business app keeps working.</li><li>To end it on Meta’s side too: on the phone, open Settings → Account → Business Platform → Disconnect.</li></ul>
        <p>Only want a break? Use <b>Pause</b>.</p>
        <button disabled={busy} onClick={() => { setOff(false); run(waDisconnect) }} className={button('danger') + ' w-full'}>Disconnect</button></div></Sheet>}
    </div>
  )
}

const Test = ({ number }: { number: string }) => <div className="rounded-xl bg-warn-bg p-4 text-sm"><p className="font-semibold text-warn">One step left: send a test message</p><ol className="mt-2 list-decimal space-y-1 pl-5"><li>Take <b>another phone</b>, not the business phone.</li><li>Send this to {showPhone(number)}: <b>“What are the fees for AML &amp; KYC?”</b></li><li>Wait here. This page changes to Connected when the message is in the CRM.</li></ol><p className="mt-2">A finished scan alone is not proof, so the CRM waits for a real message.</p></div>

/** Runs Meta's window, then hands the short-lived code to the server, which checks everything again. */
function Connect({ setup, number, onClose, onEnd }: { setup: Setup; number: string; onClose: () => void; onEnd: (f: { code: string; got?: string | null } | null) => void }) {
  const [sure, setSure] = useState(false); const [step, setStep] = useState<'ready' | 'meta' | 'saving'>('ready'); const [fb, setFb] = useState<FB | null>(null); const [bad, setBad] = useState<string | null>(null)
  const id = useRef<string | null>(null), got = useRef<{ waba?: string; cancel?: string; error?: boolean }>({}), opened = useRef(false)
  useEffect(() => { let on = true; loadMeta(setup.app_id!).then((f) => { if (on) setFb(f) }, () => { if (on) setBad('sdk') }); void waStart().then((x) => { if (on) { id.current = x; if (!x) setBad('save_failed') } }); return () => { on = false } }, [setup.app_id])
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!fromMeta(e.origin) || typeof e.data !== 'string') return
      try { const d = JSON.parse(e.data); if (d?.type !== 'WA_EMBEDDED_SIGNUP') return
        if (String(d.event).startsWith('FINISH')) got.current.waba = String(d.data?.waba_id ?? '')
        else if (d.event === 'CANCEL' || d.event === 'ERROR') { got.current.cancel = String(d.data?.current_step ?? ''); got.current.error = Boolean(d.data?.error_code || d.data?.error_message) } } catch { /* other messages of the window */ }
    }
    window.addEventListener('message', hear); return () => window.removeEventListener('message', hear)
  }, [])
  const end = useCallback(async (code: string) => { if (id.current) await waEnd(id.current, code, got.current.cancel); onEnd({ code }) }, [onEnd])
  const start = () => { // called directly by the tap, so the browser lets the window open
    if (!fb || !id.current) return
    got.current = {}; opened.current = true; setStep('meta')
    fb.login((r) => { void (async () => {
      const code = r?.authResponse?.code
      if (!code) return end(got.current.error ? 'ineligible' : 'cancelled')
      setStep('saving'); for (let i = 0; i < 20 && !got.current.waba; i++) await new Promise((x) => setTimeout(x, 200))
      const f = await waFinish(id.current!, code, got.current.waba ?? '').catch(() => ({ ok: false, code: 'server_unreachable', got: null })); onEnd(f.ok ? null : { code: f.code ?? 'save_failed', got: f.got })
    })() }, { config_id: setup.config_id, response_type: 'code', override_default_response_type: true, extras: { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' } })
  }
  return (
    <Sheet title={step === 'ready' ? 'Connect WhatsApp' : 'Setup in progress'} locked={step === 'saving'} onClose={() => { if (step === 'ready' && id.current) void waEnd(id.current, 'cancelled').then(onClose); else if (step === 'meta') void end('cancelled'); else onClose() }}>
      {step === 'ready' ? <div className="space-y-4 text-sm">
        <p className="text-base">Open WhatsApp Business on the phone that uses <b>{showPhone(number)}</b>. Scan the QR code if prompted, or follow the verification steps shown.</p>
        <ol className="list-decimal space-y-2 pl-5"><li>Do this on a laptop, with the business phone next to you.</li><li>Log in with the Facebook account that manages NaukriSala’s business.</li><li>Choose <b>Connect your existing WhatsApp Business app</b> and type {showPhone(number)}.</li><li>On the phone, open the message from Facebook Business, tap <b>Connect to the Business Platform</b>, and scan or confirm.</li><li>When it asks to share chat history, choose <b>not to share</b>. Old chats are not needed.</li></ol>
        <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer font-semibold">What changes on the phone</summary><ul className="mt-2 list-disc space-y-1.5 pl-5">{CHANGES.map((x) => <li key={x}>{x}</li>)}</ul></details>
        <label className="flex min-h-11 items-start gap-3 font-medium"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5 size-5 shrink-0" /> I have the business phone with me, and I accept these changes.</label>
        {bad && <Problem code={bad} />}
        <button disabled={!sure || !fb || Boolean(bad)} onClick={start} className={button('primary') + ' w-full'}>{!fb && !bad ? 'Loading…' : <><ExternalLink size={18} /> Open Meta setup</>}</button>
      </div> : <div className="space-y-3 py-4 text-center text-sm"><LoaderCircle size={32} className="mx-auto animate-spin text-blue-text" />{step === 'meta' ? <><p className="text-base font-semibold">Finish the steps in the Meta window</p><p className="text-muted">Keep this page open. If you closed the window, close this box and start again.</p></> : <><p className="text-base font-semibold">Checking the number with Meta…</p><p className="text-muted">This takes a few seconds.</p></>}</div>}
    </Sheet>
  )
}

function FirstTime({ setup, project, busy, onPartner }: { setup: Setup | null; project: string; busy: boolean; onPartner: () => void }) {
  const secrets = project ? `https://supabase.com/dashboard/project/${project}/functions/secrets` : null, A = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-blue-text underline">{children}</a>
  return (
    <section className="card space-y-4 p-5">
      <div><h2 className="text-lg font-semibold">Before the first connection</h2><p className="mt-1 text-sm text-muted">Meta lets a CRM read a WhatsApp Business app number only through an approved app. Choose one way.</p></div>
      <div className="rounded-xl border border-line p-4">
        <h3 className="font-semibold">Way 1: NaukriSala’s own Meta app</h3><p className="text-sm text-muted">No monthly fee. Meta checks the business and the app first, which can take 2 weeks or more.</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
          <li>In <A href="https://business.facebook.com/settings/security">Meta Business settings</A>, verify the business with its documents.</li>
          <li>In <A href="https://developers.facebook.com/apps">Meta for Developers</A>, create an app with the use case <b>Connect with customers through WhatsApp</b>, and link the same business.</li>
          <li>In the app: WhatsApp → <b>Become a Tech Provider</b>. Send it for App Review with <b>whatsapp_business_management</b> and <b>whatsapp_business_messaging</b>.</li>
          <li>Facebook Login for Business: add the domain <b>naukrisala-crm.vercel.app</b>, turn on <b>Login with the JavaScript SDK</b>, and make a configuration of the type <b>WhatsApp Embedded Signup</b>.</li>
          <li>Type these three values yourself in {secrets ? <A href={secrets}>Edge Function Secrets</A> : 'Edge Function Secrets'}. Never send them in a chat.</li>
        </ol>
        <ul className="mt-3 flex flex-wrap gap-2">{['META_APP_ID', 'META_CONFIG_ID', 'META_APP_SECRET'].map((k) => { const ok = setup && !setup.missing.includes(k); return <li key={k} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-xs ${ok ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{ok ? <Check size={14} /> : <TriangleAlert size={14} />}{k}{ok ? '' : ' missing'}</li> })}</ul>
      </div>
      <div className="rounded-xl border border-line p-4 text-sm">
        <h3 className="text-base font-semibold">Way 2: an official Meta partner</h3><p className="text-muted">Faster, because the partner’s app is approved already. Most charge a monthly fee. Agree the price before you connect the number.</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5"><li>Choose a partner that offers <b>Coexistence</b> and passes on Meta’s events unchanged.</li><li>Give them this address: <code className="break-all">{project ? `https://${project}.supabase.co/functions/v1/wa-intake` : '(the receiving address)'}</code>, fields <b>messages</b>, <b>smb_message_echoes</b> and <b>account_update</b>, with the header <code>x-crm-key</code>.</li><li>Save the same key in {secrets ? <A href={secrets}>Edge Function Secrets</A> : 'Edge Function Secrets'} as <code>WHATSAPP_WEBHOOK_KEY</code>: at least 24 random characters.</li><li>Do the QR step on the partner’s page. Then press the button here.</li></ol>
        <button disabled={busy || !setup?.partner} onClick={onPartner} className={button('secondary', 'sm') + ' mt-3'}>I finished the partner’s steps</button>{!setup?.partner && <p className="mt-2 text-xs text-muted">Works after WHATSAPP_WEBHOOK_KEY is saved.</p>}
      </div>
    </section>
  )
}
