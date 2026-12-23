'use client'

import { Copy, KeyRound } from 'lucide-react'
import { useState, useTransition } from 'react'
import { newWebhookKey } from '@/lib/lead-actions'
import { sheetSync } from '@/lib/sheet-sync'
import { useToast } from './client'
import { button } from './ui'

export function WebsiteLeads({ endpoint, hasKey }: { endpoint: string; hasKey: boolean }) {
  const toast = useToast(); const [busy, go] = useTransition(); const [key, setKey] = useState(''); const [made, setMade] = useState(hasKey)
  const copy = (t: string, what: string) => { navigator.clipboard.writeText(t); toast({ ok: true, message: `${what} copied.` }) }
  const sheet = sheetSync(endpoint)
  return (
    <div className="grid max-w-4xl gap-5 [&>*]:min-w-0">
      <section className="card p-5">
        <h2 className="text-lg font-semibold">1. Secret key</h2>
        <p className="mt-1 text-sm text-muted">The website sends this key with every lead. It is shown only once; the CRM keeps only a scrambled copy. Making a new key stops the old one.</p>
        {key ? (
          <div className="mt-3 rounded-lg bg-warn-bg p-3">
            <p className="mb-2 text-sm font-semibold text-warn">Copy it now and paste it in Apps Script → Project Settings → Script Properties as CRM_KEY. Do not send it on WhatsApp or in a chat.</p>
            <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded bg-surface p-2 text-sm">{key}</code><button onClick={() => copy(key, 'Key')} className={button('secondary', 'sm')}><Copy size={16} /> Copy</button></div>
          </div>
        ) : <p className="mt-3 text-sm font-medium">{made ? 'A key is active.' : 'No key yet: website leads are switched off.'}</p>}
        <button disabled={busy} onClick={() => { if (made && !confirm('Make a new key? The website will stop sending leads until you paste the new key.')) return; go(async () => { const r = await newWebhookKey(); if (r?.ok) { setKey(String(r.data)); setMade(true) } else toast(r) }) }} className={button(made ? 'secondary' : 'primary', 'sm') + ' mt-3'}><KeyRound size={16} /> {made ? 'Make a new key' : 'Make key'}</button>
      </section>
      <section className="card p-5">
        <h2 className="text-lg font-semibold">2. Address the website sends to</h2>
        <div className="mt-2 flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded bg-tint p-2 text-sm">{endpoint}</code><button onClick={() => copy(endpoint, 'Address')} className={button('secondary', 'sm')}><Copy size={16} /> Copy</button></div>
        <p className="mt-2 text-sm text-muted">Fields: full_name and mobile are needed. Optional: whatsapp, email, city, course, source, notes. Form fields named name / phone / message also work.</p>
      </section>
      <section className="card p-5">
        <h2 className="text-lg font-semibold">3. Connect a lead sheet (live)</h2>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
          <li>Open the Google Sheet that receives the form. Extensions → Apps Script.</li>
          <li>Press + next to Files → Script, name it <b>crm</b>, and paste the code below. Do not change the code that is already there.</li>
          <li>Gear icon (Project Settings) → Script Properties → Add: name <b>CRM_KEY</b>, value your key. Save.</li>
          <li>Back in the editor choose <b>setup</b> in the top bar, press Run, and allow the permissions.</li>
          <li>Do the same in every lead sheet, with the same key.</li>
        </ol>
        <p className="mt-2 text-sm text-muted">New rows arrive in the CRM within seconds for Google Forms, and within 5 minutes in every other case. Old rows are not sent. The same mobile number never creates a second lead.</p>
        <div className="mb-2 mt-4 flex items-center gap-2"><h3 className="mr-auto font-semibold">Code</h3><button onClick={() => copy(sheet, 'Code')} className={button('secondary', 'sm')}><Copy size={16} /> Copy</button></div>
        <pre className="max-h-96 overflow-auto rounded-lg bg-ink/90 p-3 text-xs leading-relaxed text-white"><code>{sheet}</code></pre>
        <p className="mt-3 text-sm text-muted">Never put the key inside website page code: anyone can read it there. A server or Apps Script may send leads to the address above.</p>
      </section>
    </div>
  )
}
