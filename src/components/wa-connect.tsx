'use client'

import { CircleCheck, Link2Off, QrCode, Smartphone, TriangleAlert } from 'lucide-react'
import { useRouter } from 'next/navigation'
import QRCode from 'qrcode'
import { useEffect, useState, useTransition } from 'react'
import { waRequest, waState } from '@/lib/free-actions'
import { ago } from '@/lib/leads'
import { useToast } from './client'
import { button, inputClass } from './ui'

type W = Awaited<ReturnType<typeof waState>>
export function WaConnect({ initial }: { initial: W }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition()
  const [w, setW] = useState<W>(initial); const [img, setImg] = useState(''); const [phone, setPhone] = useState(''); const [mode, setMode] = useState<'qr' | 'code'>('qr')
  const online = Boolean(w?.heartbeat_at && Date.now() - new Date(w.heartbeat_at).getTime() < 180_000)
  const waiting = w?.wa_desired !== 'idle' || ['qr', 'pairing', 'connecting'].includes(w?.wa_status ?? '')
  useEffect(() => { if (!waiting) return; const t = setInterval(() => { void waState().then((x) => { setW(x); if (x?.wa_status === 'connected') router.refresh() }) }, 3000); return () => clearInterval(t) }, [waiting, router])
  useEffect(() => { if (w?.wa_qr) void QRCode.toDataURL(w.wa_qr, { margin: 1, width: 280 }).then(setImg); else setImg('') }, [w?.wa_qr])
  const ask = (a: 'connect' | 'disconnect' | 'pair', p?: string) => go(async () => { const r = await waRequest(a, p); toast(r); setW(await waState()) })
  const status = w?.wa_status ?? 'offline'
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        {status === 'connected' ? <CircleCheck size={28} className="text-ok" aria-hidden /> : <QrCode size={28} className="text-muted" aria-hidden />}
        <div className="mr-auto min-w-0"><p className="text-lg font-semibold">{status === 'connected' ? `Connected as ${w?.wa_number ?? 'your WhatsApp'}` : status === 'qr' ? 'Scan the QR code' : status === 'pairing' ? 'Enter the code on your phone' : status === 'connecting' ? 'Connecting…' : status === 'logged_out' ? 'Disconnected from the phone' : 'Not connected'}</p>
          <p className="text-sm text-muted">{!online ? (w?.heartbeat_at ? `Free server offline since ${ago(w.heartbeat_at)}` : 'Set up the free server first (Settings → Free server).') : 'Free: linked device on the free server.'}{w?.wa_error && <span className="block text-bad">{w.wa_error}</span>}</p></div>
        {status === 'connected' ? <button disabled={busy} onClick={() => { if (confirm('Disconnect WhatsApp? Alerts stop until you scan again. They stay in the app.')) ask('disconnect') }} className={button('danger', 'sm')}><Link2Off size={16} /> Disconnect</button>
          : <button disabled={busy || !online || waiting} onClick={() => (mode === 'qr' ? ask('connect') : ask('pair', phone))} className={button('primary', 'sm')}>{waiting ? 'Waiting…' : 'Connect WhatsApp'}</button>}
      </div>
      {status !== 'connected' && online && (
        <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr]">
          <div className="flex size-[280px] max-w-full items-center justify-center self-start rounded-xl border border-line bg-white p-2">
            {status === 'qr' && img ? <img src={img} alt="WhatsApp link QR code" width={264} height={264} /> : status === 'pairing' && w?.wa_pairing_code ? <p className="text-center font-mono text-3xl font-bold tracking-widest text-[#100D0A]">{w.wa_pairing_code}</p> : <p className="px-4 text-center text-sm text-zinc-500">{waiting ? 'Getting a code from the free server…' : 'Tap Connect WhatsApp'}</p>}
          </div>
          <div className="text-sm">
            <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-line/50 p-1">{([['qr', 'Scan QR (laptop)'], ['code', 'Pairing code (phone)']] as const).map(([k, l]) => <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k} className={`min-h-10 rounded-lg px-2 font-semibold ${mode === k ? 'bg-surface shadow-card' : 'text-muted'}`}>{l}</button>)}</div>
            {mode === 'qr' ? <ol className="list-decimal space-y-1 pl-5"><li>Open WhatsApp on the phone that will send alerts.</li><li>Settings → Linked devices → Link a device.</li><li>Scan this code. Done: it stays linked after server restarts.</li></ol>
              : <><label className="mb-1 block font-medium" htmlFor="wa-ph">Number of the WhatsApp that will send alerts</label><input id="wa-ph" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="98765 43210" className={inputClass} />
                <ol className="mt-2 list-decimal space-y-1 pl-5"><li>Tap Connect WhatsApp, an 8-letter code appears.</li><li>On that phone: Linked devices → Link a device → Link with phone number instead.</li><li>Type the code.</li></ol></>}
          </div>
        </div>
      )}
      <p className="mt-4 flex gap-2 rounded-lg bg-warn-bg p-3 text-sm text-warn"><TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden />
        <span><b>Use a separate WhatsApp number if you can.</b> Linked-device sending is for internal team alerts only. Sending many messages or marketing can get a number restricted by WhatsApp. The CRM sends at most 1 message a second, never bulk, and stops at the daily limit below.</span></p>
      <p className="mt-2 flex items-center gap-2 text-xs text-muted"><Smartphone size={14} aria-hidden /> The login is stored encrypted on the free server only. Disconnect removes it at once.</p>
    </div>
  )
}
