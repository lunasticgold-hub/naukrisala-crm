'use client'

import { Copy, KeyRound } from 'lucide-react'
import { useState, useTransition } from 'react'
import { newWebhookKey } from '@/lib/lead-actions'
import { useToast } from './client'
import { button } from './ui'

export function WebsiteLeads({ endpoint, hasKey }: { endpoint: string; hasKey: boolean }) {
  const toast = useToast(); const [busy, go] = useTransition(); const [key, setKey] = useState(''); const [made, setMade] = useState(hasKey)
  const k = key || 'PASTE_YOUR_KEY_HERE'
  const copy = (t: string, what: string) => { navigator.clipboard.writeText(t); toast({ ok: true, message: `${what} copied.` }) }
  const js = `// Add to the website form's submit handler
fetch('${endpoint}', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-api-key': '${k}' },
  body: JSON.stringify({ full_name: name, mobile: phone, email, city, course, source: 'Website Popup', notes: message })
})`
  const sheet = `// Google Sheet → Extensions → Apps Script. Paste, Save, then Triggers → Add → onFormSubmit (From spreadsheet, On form submit)
const CRM = '${endpoint}', KEY = '${k}'
function onFormSubmit(e) {
  const v = e.namedValues // column titles of your sheet
  const pick = (...names) => { for (const n of names) if (v[n] && v[n][0]) return String(v[n][0]); return '' }
  UrlFetchApp.fetch(CRM, { method: 'post', contentType: 'application/json', headers: { 'x-api-key': KEY }, muteHttpExceptions: true,
    payload: JSON.stringify({ full_name: pick('Name', 'Full name'), mobile: pick('Mobile', 'Phone', 'Mobile number'), email: pick('Email'),
      city: pick('City'), course: pick('Course'), source: 'Counselling Form', notes: pick('Message', 'Notes') }) })
}`
  return (
    <div className="grid max-w-4xl gap-5 [&>*]:min-w-0">
      <section className="card p-5">
        <h2 className="text-lg font-semibold">1. Secret key</h2>
        <p className="mt-1 text-sm text-muted">The website sends this key with every lead. It is shown only once; the CRM keeps only a scrambled copy. Making a new key stops the old one.</p>
        {key ? (
          <div className="mt-3 rounded-lg bg-warn-bg p-3">
            <p className="mb-2 text-sm font-semibold text-warn">Copy it now and paste it into the website code below. Do not send it on WhatsApp.</p>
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
      {[['3. Website form code (for your developer)', js], ['4. Google Sheet / Google Form sync', sheet]].map(([t, code]) => (
        <section key={t} className="card p-5">
          <div className="mb-2 flex items-center gap-2"><h2 className="mr-auto text-lg font-semibold">{t}</h2><button onClick={() => copy(code, 'Code')} className={button('secondary', 'sm')}><Copy size={16} /> Copy</button></div>
          <pre className="overflow-x-auto rounded-lg bg-ink/90 p-3 text-xs leading-relaxed text-white"><code>{code}</code></pre>
        </section>
      ))}
    </div>
  )
}
