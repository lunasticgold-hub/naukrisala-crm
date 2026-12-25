'use client'

import { Copy } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { shortWhen } from '@/lib/leads'
import { noteCheck, noteKey, noteSwitch } from '@/lib/meeting-actions'
import type { BotState } from '@/lib/note-bot'
import { useToast } from './client'
import { button } from './ui'

/** Admin: the switch, the server's pulse, and its key. */
export function NoteBotSettings({ bot, google }: { bot: BotState; google: boolean }) {
  const router = useRouter(); const toast = useToast(); const [busy, go] = useTransition(); const [key, setKey] = useState('')
  const h = bot.health ?? {}
  const row = (ok: boolean | undefined, label: string, bad: string) => <li className="flex gap-2"><span aria-hidden className={ok ? 'text-ok' : 'text-bad'}>{ok ? '✓' : '✗'}</span><span>{ok ? label : bad}</span></li>
  return (
    <section className="card p-4 lg:col-span-2">
      <div className="flex flex-wrap items-center gap-2"><h2 className="mr-auto font-semibold">“NaukriSala Notes” joins your Google Meets</h2>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${bot.on && bot.online ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{!bot.on ? 'Off' : bot.online ? 'On' : 'On, but its server is offline'}</span></div>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
        <li>It joins every Google Meet in your connected calendar 1 minute before the start, muted and with the camera off. You admit it from the lobby.</li>
        <li>It writes down what is said, by name, in English, Hindi or both. After the meeting the CRM makes the summary, decisions and tasks. Tasks wait for your approval.</li>
        <li><b>Nothing is recorded.</b> The sound is only in the server’s memory while it is turned into text. Only text is kept.</li>
        <li>The finished text (not the sound) goes to Groq’s free AI for the summary. Phone numbers and emails are taken out first.</li>
        <li>Everyone in the call sees it in the list of people. Tell guests that notes are being taken.</li>
      </ul>
      <div className="mt-3 rounded-lg border border-line p-3 text-sm">
        <p className="font-medium">Server: {bot.online ? 'answering' : bot.seen_at ? `last answered ${shortWhen(bot.seen_at)}` : 'not connected yet'}{h.version && ` · Vexa ${h.version}`}</p>
        {h.at && <><ul className="mt-1 space-y-0.5">{h.bot != null && row(h.bot, 'Note taker files are complete', 'A part of the note taker is missing. Install the newest version')}{row(h.speech, 'Speech to text works', 'Speech to text does not answer')}{row(h.browser, 'Browser starts', 'The browser does not start')}{row(h.meet, 'Google Meet opens', 'Google Meet does not open from the server')}</ul><p className="mt-1 text-xs text-muted">Checked {shortWhen(h.at)}. It checks itself every day and tells you when something breaks.</p></>}
        <p className="mt-2">Calendar: {!google ? 'not connected. Connect it below.' : bot.calendar_error ? <span className="font-medium text-bad">{bot.calendar_error}</span> : bot.calendar_at ? `read ${shortWhen(bot.calendar_at)}` : 'read every 3 minutes while this is on'}</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={busy || (!bot.on && !bot.key)} onClick={() => go(async () => { toast(await noteSwitch(!bot.on)); router.refresh() })} className={button(bot.on ? 'secondary' : 'primary', 'sm')}>{bot.on ? 'Switch off' : 'Switch on'}</button>
        {bot.online && <button disabled={busy} onClick={() => go(async () => toast(await noteCheck()))} className={button('secondary', 'sm')}>Check it now</button>}
        <button disabled={busy} onClick={() => { if (bot.key && !confirm('Make a new key? The server stops working until the new key is put there.')) return; go(async () => { const r = await noteKey(); toast(r); if (r?.ok) setKey(String(r.data)); router.refresh() }) }} className={button('secondary', 'sm')}>{bot.key ? 'New server key' : 'Make server key'}</button>
      </div>
      {!bot.key && <p className="mt-2 text-sm text-muted">First make the server key. The server’s setup asks for it.</p>}
      {key && <div className="mt-3 rounded-lg bg-warn-bg p-3 text-sm text-warn"><p className="font-semibold">Shown once. Put it only on the server, never in a chat or message.</p>
        <button onClick={() => { void navigator.clipboard.writeText(key).then(() => toast({ ok: true, message: 'Key copied.' })) }} className={button('secondary', 'sm') + ' mt-2'}><Copy size={16} /> Copy key</button></div>}
    </section>
  )
}
