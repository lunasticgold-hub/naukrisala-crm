'use client'

import { useState, useTransition } from 'react'
import { saveNoteTaker } from '@/lib/meeting-actions'
import type { NoteTaker } from '@/lib/meetings'
import { useToast } from './client'
import { button, inputClass } from './ui'

export function NoteTakerSettings({ s }: { s: NoteTaker }) {
  const toast = useToast(); const [busy, go] = useTransition(); const [v, setV] = useState(s); const [vocab, setVocab] = useState((s.vocabulary ?? []).join(', '))
  const t = (k: keyof NoteTaker, label: string, hint?: string) => (
    <label className="flex min-h-14 items-center justify-between gap-3 py-2"><span><span className="block font-medium">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span>
      <input type="checkbox" checked={Boolean(v[k])} onChange={(e) => setV({ ...v, [k]: e.target.checked })} className="size-6 shrink-0" /></label>)
  return (
    <div className="grid max-w-4xl items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
      <section className="card p-5 lg:col-span-2">
        <h2 className="text-lg font-semibold">Connection</h2>
        <p className={`mt-2 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${s.provider_connected ? 'bg-ok-bg text-ok' : 'bg-warn-bg text-warn'}`}>{s.provider_connected ? 'Bot connected' : 'Not connected yet'}</p>
        {!s.provider_connected && <div className="mt-3 space-y-2 text-sm">
          <p>To let the bot join calls by itself, three things are needed. Until then, meetings, notes, action items, review and email sending all work by hand.</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li><b>Meeting-bot account</b> (Recall.ai: about $0.50 per recording hour + $0.15 for transcripts, first 5 hours free). You sign up; the key goes into Vercel settings, never into chat.</li>
            <li><b>Google sign-in setup</b> for your Calendar and Gmail, so the bot sees your meetings and notes can be sent from your Gmail.</li>
            <li><b>The notes@naukrisala.in mailbox</b> (or an alias) so the bot can be a guest on invites.</li>
          </ol>
        </div>}
      </section>
      <section className="card divide-y divide-line px-5">
        <h2 className="py-3 text-lg font-semibold">Auto-join</h2>
        {t('paused', 'Pause note taker for all meetings', 'Nothing records until you turn this off.')}
        {t('join_organised', 'Join meetings I organise')}
        {t('join_invited', 'Join meetings I accept')}
        {t('external_off', 'Stay off in student / outside calls unless I turn it on')}
      </section>
      <section className="card divide-y divide-line px-5">
        <h2 className="py-3 text-lg font-semibold">Managers</h2>
        {t('manager_remove', 'Managers can remove the note taker from meetings they organise')}
        {t('manager_send', 'Managers can email notes for meetings they organise')}
        <label className="block py-3"><span className="mb-1 block font-medium">Unapproved tasks in emails</span>
          <select value={v.proposed_in_email ?? 'omit'} onChange={(e) => setV({ ...v, proposed_in_email: e.target.value as 'omit' | 'label' })} className={inputClass}><option value="omit">Leave them out</option><option value="label">Show as “Proposed — pending confirmation”</option></select></label>
      </section>
      <section className="card space-y-3 p-5 lg:col-span-2">
        <label className="block"><span className="mb-1 block font-medium">Keep recordings for (days)</span><input inputMode="numeric" value={v.retention_days ?? 180} onChange={(e) => setV({ ...v, retention_days: Number(e.target.value) || 0 })} className={inputClass + ' max-w-40'} /></label>
        <label className="block"><span className="mb-1 block font-medium">Words the note taker must spell right</span><textarea value={vocab} onChange={(e) => setVocab(e.target.value)} rows={2} className={inputClass + ' h-auto py-2'} /><span className="text-sm text-muted">Separate with commas: course names, team names, NaukriSala terms.</span></label>
        {(s.removed_series ?? []).length > 0 && <p className="text-sm">Series without note taker: {s.removed_series.join(', ')} (add it back from the meeting page).</p>}
        <button disabled={busy} onClick={() => go(async () => toast(await saveNoteTaker({ paused: v.paused, join_organised: v.join_organised, join_invited: v.join_invited, external_off: v.external_off, manager_remove: v.manager_remove, manager_send: v.manager_send, proposed_in_email: v.proposed_in_email, retention_days: v.retention_days, vocabulary: vocab.split(',').map((x) => x.trim()).filter(Boolean) })))} className={button()}>Save settings</button>
      </section>
    </div>
  )
}
