'use client'

import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { saveDepartment, saveFounderSettings, saveKpi, saveLines, savePlaceholder, saveProfile, saveProgressSettings } from '@/lib/workspace-actions'
import { roleName, type Dept, type FounderSettings, type Kpi, type Line, type Placeholder } from '@/lib/workspace'
import { Sheet, useToast } from './client'
import { DeptChip } from './people-bits'
import { Avatar, button, Field, Input, inputClass } from './ui'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
type Res = { ok: boolean; message: string; field?: string } | null

/* ---------------- call booking ---------------- */
export function FounderSettingsForm({ fs }: { fs: FounderSettings }) {
  const [v, setV] = useState(fs); const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter(); const [err, setErr] = useState<Res>(null)
  const num = (k: keyof FounderSettings, label: string, hint: string) => <Field label={label} hint={hint}><Input type="number" inputMode="numeric" value={String(v[k])} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} /></Field>
  const setWin = (d: string, i: number, j: 0 | 1, val: string) => setV({ ...v, windows: { ...v.windows, [d]: v.windows[d].map((w, x) => (x === i ? (j === 0 ? [val, w[1]] : [w[0], val]) : w)) as [string, string][] } })
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <section className="card p-5">
        <h2 className="mb-3 text-lg font-semibold">Available times</h2>
        <ul className="space-y-3">{DAYS.map((name, i) => { const d = String(i + 1); const ws = v.windows[d] ?? []; return (
          <li key={d} className="border-b border-line pb-3 last:border-0">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">{name}</span>{!ws.length && <span className="text-sm text-muted">Off</span>}
              <button type="button" onClick={() => setV({ ...v, windows: { ...v.windows, [d]: [...ws, ['15:00', '17:30']] } })} className={button('ghost', 'sm')}><Plus size={16} /> Add time</button></div>
            {ws.map((w, x) => <div key={x} className="mt-2 flex items-center gap-2"><input type="time" aria-label={`${name} start`} value={w[0]} onChange={(e) => setWin(d, x, 0, e.target.value)} className={inputClass + ' h-11 flex-1'} /><span className="text-muted">to</span><input type="time" aria-label={`${name} end`} value={w[1]} onChange={(e) => setWin(d, x, 1, e.target.value)} className={inputClass + ' h-11 flex-1'} />
              <button type="button" onClick={() => setV({ ...v, windows: { ...v.windows, [d]: ws.filter((_, y) => y !== x) } })} aria-label="Remove this time" className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-tint"><X size={18} /></button></div>)}
          </li>) })}</ul>
      </section>
      <section className="card space-y-4 p-5">
        <h2 className="text-lg font-semibold">Rules</h2>
        <Field label="Call length"><select value={v.slot_minutes} onChange={(e) => setV({ ...v, slot_minutes: Number(e.target.value) })} className={inputClass}><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>60 minutes</option></select></Field>
        <div className="grid grid-cols-2 gap-3">
          {num('buffer_minutes', 'Buffer (minutes)', 'Gap between calls')}{num('min_notice_hours', 'Minimum notice (hours)', 'No last-minute bookings')}
          {num('max_advance_days', 'Book up to (days ahead)', '')}{num('max_per_day', 'Max calls a day', '')}{num('max_active_per_member', 'Upcoming per person', 'Booked at the same time')}
        </div>
        <fieldset><legend className="mb-1.5 text-sm font-medium">Approval</legend>
          {[['auto', 'Confirm bookings at once (recommended)'], ['approve', 'I approve each booking first']].map(([k, l]) => <label key={k} className="flex min-h-11 items-center gap-2 text-sm"><input type="radio" name="approval" checked={v.approval === k} onChange={() => setV({ ...v, approval: k as 'auto' | 'approve' })} className="size-5" />{l}</label>)}</fieldset>
        <p className="rounded-lg bg-tint p-3 text-sm text-blue-text">Busy times on your Google Calendar (including Calendly bookings) are hidden automatically once Google is connected in Settings → Note taker. Someone with 2 no-shows in 30 days needs your approval for new bookings.</p>
        {err && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
        <button disabled={busy} onClick={() => go(async () => { const r = await saveFounderSettings(v as never); toast(r); setErr(r?.ok ? null : r); if (r?.ok) router.refresh() })} className={button() + ' w-full'}>{busy ? 'Saving…' : 'Save availability'}</button>
      </section>
    </div>
  )
}

/* ---------------- organisation ---------------- */
type P = { id: string; full_name: string; role: string; title: string | null; departments: string[]; publish: string[]; away_from: string | null; away_until: string | null }
export function OrgSettings({ people, depts, lines, holders, kpis, th, focus }: { people: P[]; depts: Dept[]; lines: Line[]; holders: Placeholder[]; kpis: Kpi[]; th: { green_pct: number; amber_pct: number; red_overdue: number; overloaded: number }; focus?: string }) {
  const [person, setPerson] = useState<P | null>(people.find((p) => p.id === focus) ?? null); const [dept, setDept] = useState<Dept | null>(null); const [holder, setHolder] = useState<Placeholder | 'new' | null>(null); const [kpi, setKpi] = useState<Kpi | { department_id: string } | null>(null)
  const name = Object.fromEntries(people.map((p) => [p.id, p.full_name])); const dmap = Object.fromEntries(depts.map((d) => [d.id, d]))
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-1 text-lg font-semibold">People</h2><p className="mb-3 text-sm text-muted">Job title, departments, who can publish in Brain, second manager (dual reporting), dotted lines, leave. The main manager is set in Team members.</p>
        <ul className="card divide-y divide-line">{people.map((p) => { const ls = lines.filter((l) => l.user_id === p.id); return (
          <li key={p.id}><button onClick={() => setPerson(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-tint/60">
            <Avatar name={p.full_name} size={36} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.full_name} <span className="text-xs font-normal text-muted">{roleName(p.role)}</span></span><span className="block truncate text-xs text-muted">{p.title ?? 'No title'} · {ls.length ? 'reports to ' + ls.map((l) => `${name[l.manager_id]?.split(' ')[0]}${l.line_type === 'dotted' ? ' (dotted)' : ''}`).join(' + ') : 'top of the chart'}</span>
              <span className="mt-1 flex flex-wrap gap-1">{p.departments.map((d) => dmap[d] && <DeptChip key={d} d={dmap[d]} href={false} />)}</span></span>
            <Pencil size={16} className="text-muted" />
          </button></li>) })}</ul>
      </section>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Departments</h2>
        <ul className="card divide-y divide-line">{depts.map((d) => <li key={d.id}><button onClick={() => setDept(d)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-tint/60"><span aria-hidden className="size-3 rounded-full" style={{ background: d.colour }} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{d.name}</span><span className="text-xs text-muted">{d.status === 'tbc' ? 'Owner TBC' : d.lead_user_id ? `Lead: ${name[d.lead_user_id] ?? '—'}` : 'No lead'}{d.status === 'planned' ? ' · Planned' : ''}{d.is_private_default ? ' · tasks private by default' : ''}</span></span><Pencil size={16} className="text-muted" /></button></li>)}</ul>
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">Planned roles on the org chart</h2><button onClick={() => setHolder('new')} className={button('ghost', 'sm')}><Plus size={18} /> Add</button></div>
        <ul className="card divide-y divide-line">{holders.map((h) => <li key={h.id}><button onClick={() => setHolder(h)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-tint/60"><span className="min-w-0 flex-1"><span className="block font-medium">{h.label}</span><span className="text-xs text-muted">{h.status === 'tbc' ? 'Owner TBC' : 'Planned'} · under {h.manager_id ? name[h.manager_id] : '—'}{h.dotted_manager_id ? ` · coordinates with ${name[h.dotted_manager_id]}` : ''}</span></span><Pencil size={16} className="text-muted" /></button></li>)}
          {!holders.length && <li className="p-4 text-sm text-muted">None.</li>}</ul>
      </section>
      <section>
        <h2 className="mb-1 text-lg font-semibold">Department numbers (KPIs)</h2><p className="mb-3 text-sm text-muted">Shown on department pages and asked for in the daily update. Calls, connects, demos and tasks count automatically.</p>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{depts.map((d) => (
          <div key={d.id} className="card p-3"><div className="mb-1 flex items-center justify-between gap-2 px-1"><h3 className="font-semibold">{d.short}</h3><button onClick={() => setKpi({ department_id: d.id })} className={button('ghost', 'sm')}><Plus size={16} /> Add</button></div>
            <ul className="divide-y divide-line">{kpis.filter((k) => k.department_id === d.id).map((k) => <li key={k.id}><button onClick={() => setKpi(k)} className="flex min-h-11 w-full items-center gap-2 px-1 text-left text-sm hover:bg-tint/60"><span className="flex-1">{k.name}{k.unit ? ` (${k.unit})` : ''}</span><span className="text-xs text-muted">{k.source === 'manual' ? 'daily update' : 'automatic'}{k.daily_target != null ? ` · ${k.daily_target}/day` : ''}{k.weekly_target != null ? ` · ${k.weekly_target}/week` : ''}</span></button></li>)}
              {!kpis.some((k) => k.department_id === d.id) && <li className="px-1 py-2 text-sm text-muted">None yet.</li>}</ul></div>))}</div>
      </section>
      <Thresholds th={th} />
      {person && <PersonSheet p={person} people={people} depts={depts} lines={lines.filter((l) => l.user_id === person.id)} onClose={() => setPerson(null)} />}
      {dept && <DeptSheet d={dept} people={people} onClose={() => setDept(null)} />}
      {holder && <HolderSheet h={holder === 'new' ? null : holder} people={people} depts={depts} onClose={() => setHolder(null)} />}
      {kpi && <KpiSheet k={kpi} onClose={() => setKpi(null)} />}
    </div>
  )
}
function useSave() {
  const [busy, go] = useTransition(); const toast = useToast(); const router = useRouter(); const [err, setErr] = useState<Res>(null)
  return { busy, err, run: (fn: () => Promise<Res>, done: () => void) => go(async () => { const r = await fn(); setErr(r?.ok ? null : r); if (r?.ok) { toast(r); router.refresh(); done() } }) }
}
function PersonSheet({ p, people, depts, lines, onClose }: { p: P; people: P[]; depts: Dept[]; lines: Line[]; onClose: () => void }) {
  const { busy, err, run } = useSave()
  const [title, setTitle] = useState(p.title ?? ''); const [ds, setDs] = useState(p.departments); const [pub, setPub] = useState(p.publish); const [af, setAf] = useState(p.away_from ?? ''); const [au, setAu] = useState(p.away_until ?? '')
  const primary = lines.find((l) => l.is_primary)
  const [extra, setExtra] = useState(lines.filter((l) => !l.is_primary).map((l) => ({ manager_id: l.manager_id, type: l.line_type })))
  const name = Object.fromEntries(people.map((x) => [x.id, x.full_name]))
  return (
    <Sheet title={p.full_name} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Job title"><Input data-focus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Social Media, Design & Video" /></Field>
        <fieldset><legend className="mb-1 text-sm font-medium">Departments</legend>
          <ul className="divide-y divide-line rounded-xl border border-line">{depts.map((d) => <li key={d.id} className="flex min-h-12 items-center gap-2 px-3">
            <label className="flex flex-1 items-center gap-2 text-sm"><input type="checkbox" checked={ds.includes(d.id)} onChange={(e) => setDs(e.target.checked ? [...ds, d.id] : ds.filter((x) => x !== d.id))} className="size-5" />{d.name}</label>
            {ds.includes(d.id) && <label className="flex items-center gap-1.5 text-xs text-muted"><input type="checkbox" checked={pub.includes(d.id)} onChange={(e) => setPub(e.target.checked ? [...pub, d.id] : pub.filter((x) => x !== d.id))} className="size-4" /> Brain publisher</label>}</li>)}</ul></fieldset>
        <div>
          <p className="mb-1 text-sm font-medium">Reporting lines</p>
          <p className="mb-2 text-sm text-muted">Main manager: <b>{primary ? name[primary.manager_id] : 'none (top)'}</b> (change in Team members).</p>
          {extra.map((l, i) => <div key={i} className="mb-2 flex gap-2"><select value={l.manager_id} onChange={(e) => setExtra(extra.map((x, j) => (j === i ? { ...x, manager_id: e.target.value } : x)))} aria-label="Also reports to" className={inputClass + ' h-11 flex-1 text-sm'}><option value="">Pick someone</option>{people.filter((x) => x.id !== p.id && x.id !== primary?.manager_id && (l.type === 'dotted' || x.role !== 'caller')).map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select>
            <select value={l.type} onChange={(e) => setExtra(extra.map((x, j) => (j === i ? { ...x, type: e.target.value as 'solid' | 'dotted' } : x)))} aria-label="Line type" className={inputClass + ' h-11 w-36 text-sm'}><option value="solid">Second manager</option><option value="dotted">Dotted line</option></select>
            <button onClick={() => setExtra(extra.filter((_, j) => j !== i))} aria-label="Remove line" className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-tint"><Trash2 size={16} /></button></div>)}
          <button onClick={() => setExtra([...extra, { manager_id: '', type: 'solid' }])} className={button('ghost', 'sm')}><Plus size={16} /> Add a line</button>
          <p className="mt-1 text-xs text-muted">Second manager: sees their full work and progress, like the main manager. Dotted line: coordinates only (shown on the chart).</p>
        </div>
        <div className="grid grid-cols-2 gap-3"><Field label="Away from"><input type="date" value={af} onChange={(e) => setAf(e.target.value)} className={inputClass} /></Field><Field label="Away until" error={err?.field === 'away_until' ? err.message : undefined}><input type="date" value={au} onChange={(e) => setAu(e.target.value)} className={inputClass} /></Field></div>
        {err && err.field !== 'away_until' && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
        <button disabled={busy} onClick={() => run(async () => { const a = await saveProfile(p.id, { title, departments: ds, publish: pub, away_from: af, away_until: au }); if (!a?.ok) return a; return saveLines(p.id, extra.filter((l) => l.manager_id)) }, onClose)} className={button() + ' w-full'}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </Sheet>
  )
}
function DeptSheet({ d, people, onClose }: { d: Dept; people: P[]; onClose: () => void }) {
  const { busy, err, run } = useSave()
  return (
    <Sheet title={d.name} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveDepartment({ id: d.id, name: String(f.get('name')), short: String(f.get('short')), description: String(f.get('description')), lead_user_id: String(f.get('lead')), status: String(f.get('status')) }), onClose) }}>
        <Field label="Name"><Input name="name" defaultValue={d.name} /></Field>
        <Field label="Short name"><Input name="short" defaultValue={d.short} maxLength={24} /></Field>
        <Field label="What this team does"><textarea name="description" defaultValue={d.description ?? ''} rows={2} className={inputClass + ' h-auto py-2'} /></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Lead" error={err?.field === 'lead_user_id' ? err.message : undefined}><select name="lead" defaultValue={d.lead_user_id ?? ''} className={inputClass}><option value="">No lead</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
          <Field label="Status"><select name="status" defaultValue={d.status} className={inputClass}><option value="active">Active</option><option value="planned">Planned</option><option value="tbc">Owner TBC</option></select></Field></div>
        {err && !err.field && <p role="alert" className="text-sm font-medium text-bad">{err.message}</p>}
        <button disabled={busy} className={button() + ' w-full'}>Save department</button>
      </form>
    </Sheet>
  )
}
function HolderSheet({ h, people, depts, onClose }: { h: Placeholder | null; people: P[]; depts: Dept[]; onClose: () => void }) {
  const { busy, err, run } = useSave()
  return (
    <Sheet title={h ? h.label : 'Add a planned role'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => savePlaceholder({ id: h?.id ?? '', label: String(f.get('label')), description: String(f.get('description')), manager_id: String(f.get('manager')), dotted_manager_id: String(f.get('dotted')), department_id: String(f.get('dept')), status: String(f.get('status')) }), onClose) }}>
        <Field label="Role" error={err?.field === 'label' ? err.message : undefined}><Input name="label" data-focus defaultValue={h?.label ?? ''} placeholder="e.g. Tutor" /></Field>
        <Field label="Note"><Input name="description" defaultValue={h?.description ?? ''} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Reports to"><select name="manager" defaultValue={h?.manager_id ?? ''} className={inputClass}><option value="">—</option>{people.filter((p) => p.role !== 'caller').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
          <Field label="Coordinates with"><select name="dotted" defaultValue={h?.dotted_manager_id ?? ''} className={inputClass}><option value="">—</option>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></Field>
          <Field label="Department"><select name="dept" defaultValue={h?.department_id ?? ''} className={inputClass}><option value="">—</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.short}</option>)}</select></Field>
          <Field label="Status"><select name="status" defaultValue={h?.status ?? 'planned'} className={inputClass}><option value="planned">Planned</option><option value="tbc">Owner TBC</option></select></Field>
        </div>
        <p className="text-sm text-muted">When you hire for it, add the person in Team members, then remove this card.</p>
        <div className="flex gap-2"><button disabled={busy} className={button() + ' flex-1'}>Save</button>{h && <button type="button" disabled={busy} onClick={() => run(() => savePlaceholder({ id: h.id, remove: true }), onClose)} className={button('danger')}>Remove</button>}</div>
      </form>
    </Sheet>
  )
}
function KpiSheet({ k, onClose }: { k: Kpi | { department_id: string }; onClose: () => void }) {
  const { busy, err, run } = useSave(); const e = 'id' in k ? k : null
  return (
    <Sheet title={e ? e.name : 'Add a number to track'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); run(() => saveKpi({ id: e ? String(e.id) : '', department_id: k.department_id, name: String(f.get('name')), unit: String(f.get('unit')), source: e?.source ?? 'manual', daily_target: String(f.get('daily')), weekly_target: String(f.get('weekly')) }), onClose) }}>
        <Field label="Name" error={err?.field === 'name' ? err.message : undefined}><Input name="name" data-focus defaultValue={e?.name ?? ''} placeholder="e.g. Posts published" /></Field>
        <div className="grid grid-cols-3 gap-3"><Field label="Unit"><Input name="unit" defaultValue={e?.unit ?? ''} placeholder="%, hours" /></Field><Field label="Daily target"><Input name="daily" inputMode="decimal" defaultValue={e?.daily_target ?? ''} /></Field><Field label="Weekly target"><Input name="weekly" inputMode="decimal" defaultValue={e?.weekly_target ?? ''} /></Field></div>
        <p className="text-sm text-muted">{e && e.source !== 'manual' ? 'This number is counted automatically from the CRM.' : 'Each person in the department fills this in on their daily update.'}</p>
        <div className="flex gap-2"><button disabled={busy} className={button() + ' flex-1'}>Save</button>{e && <button type="button" disabled={busy} onClick={() => run(() => saveKpi({ id: String(e.id), remove: true }), onClose)} className={button('danger')}>Remove</button>}</div>
      </form>
    </Sheet>
  )
}
function Thresholds({ th }: { th: { green_pct: number; amber_pct: number; red_overdue: number; overloaded: number } }) {
  const [v, setV] = useState(th); const { busy, err, run } = useSave()
  const f = (k: keyof typeof th, label: string) => <Field label={label}><Input type="number" inputMode="numeric" value={String(v[k])} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} /></Field>
  return (
    <section id="thresholds" className="card p-5">
      <h2 className="mb-1 text-lg font-semibold">Progress colours</h2><p className="mb-3 text-sm text-muted">Green, amber and red on People → Progress. Shown to everyone with the formula.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{f('green_pct', 'Green from (% done)')}{f('amber_pct', 'Amber from (% done)')}{f('red_overdue', 'Red at (overdue tasks)')}{f('overloaded', 'Overloaded above (workload)')}</div>
      {err && <p role="alert" className="mt-2 text-sm font-medium text-bad">{err.message}</p>}
      <button disabled={busy} onClick={() => run(() => saveProgressSettings(v), () => {})} className={button('secondary', 'sm') + ' mt-4'}>Save colours</button>
    </section>
  )
}
