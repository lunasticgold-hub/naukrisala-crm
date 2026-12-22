'use client'

import { ChevronLeft, Download, FileUp } from 'lucide-react'
import Link from 'next/link'
import { useState, useTransition } from 'react'
import { importLeads } from '@/lib/lead-actions'
import { button } from './ui'

const COLS = ['full_name', 'mobile', 'whatsapp', 'email', 'city', 'state', 'graduation_year', 'current_profile', 'experience_years', 'current_company', 'course', 'source', 'priority', 'owner_email', 'stage', 'next_follow_up', 'notes']
const GUESS: Record<string, string> = { name: 'full_name', 'full name': 'full_name', phone: 'mobile', 'mobile number': 'mobile', 'whatsapp number': 'whatsapp', 'email address': 'email', owner: 'owner_email' }

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch }
    else if (ch === '"') q = true
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); if (row.some((c) => c.trim())) rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  row.push(cell); if (row.some((c) => c.trim())) rows.push(row)
  return rows
}
const valid = (m: string) => /^[6-9]\d{9}$/.test(m.replace(/[\s()+-]/g, '').replace(/^(91|0)(?=\d{10}$)/, ''))

export function ImportLeads() {
  const [rows, setRows] = useState<string[][]>([]); const [map, setMap] = useState<string[]>([]); const [busy, start] = useTransition()
  const [res, setRes] = useState<{ created: number; duplicates: { row: number; name: string; mobile: string }[]; invalid: { row: number; name: string; why: string }[] } | null>(null)
  const [err, setErr] = useState('')
  const load = async (file: File) => {
    setRes(null); setErr('')
    if (/\.xlsx?$/i.test(file.name)) return setErr('Please save the Excel sheet as CSV first (File, Save as, CSV), then upload that.')
    const r = parseCsv(await file.text())
    if (r.length < 2) return setErr('This file has no rows under the header.')
    setRows(r); setMap(r[0].map((h) => { const k = h.trim().toLowerCase(); return COLS.includes(k) ? k : GUESS[k] ?? '' }))
  }
  const body = rows.slice(1)
  const data = body.map((r) => Object.fromEntries(map.map((k, i) => [k, r[i]?.trim() ?? '']).filter(([k]) => k)))
  const bad = data.filter((d) => !d.mobile || !valid(d.mobile) || !d.full_name).length
  const sample = () => {
    const csv = COLS.join(',') + '\nRiya Sharma,9876543210,,riya@example.com,Delhi,Delhi,2023,Fresher,0,,AML & KYC,Counselling Form,hot,,New,2027-01-02 11:00,Asked about fees\n'
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'naukrisala-leads-template.csv'; a.click()
  }
  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/leads" className="-ml-2 mb-1 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-blue-text"><ChevronLeft size={18} /> Leads</Link>
      <h1 className="mb-1 text-2xl font-bold tracking-tight">Import leads</h1>
      <p className="mb-4 text-sm text-muted">Upload a CSV. Numbers already in the CRM are skipped and listed, never created twice.</p>
      <div className="mb-4 flex flex-wrap gap-2">
        <label className={button() + ' cursor-pointer'}><FileUp size={18} /> Choose CSV file<input type="file" accept=".csv,.txt,.xlsx,.xls" className="sr-only" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} /></label>
        <button onClick={sample} className={button('secondary')}><Download size={18} /> Download template</button>
      </div>
      {err && <p role="alert" className="mb-4 rounded-lg bg-bad-bg p-3 text-sm font-medium text-bad">{err}</p>}
      {rows.length > 0 && !res && (
        <>
          <h2 className="mb-2 font-semibold">1. Match the columns</h2>
          <div className="card mb-4 grid gap-2 p-3 sm:grid-cols-2">
            {rows[0].map((h, i) => (
              <label key={i} className="flex items-center gap-2 text-sm"><span className="w-1/2 truncate font-medium">{h || `Column ${i + 1}`}</span>
                <select value={map[i]} onChange={(e) => setMap(map.map((m, j) => (j === i ? e.target.value : m)))} className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2"><option value="">Skip</option>{COLS.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
            ))}
          </div>
          <h2 className="mb-2 font-semibold">2. Check the preview <span className="text-sm font-normal text-muted">{body.length} rows{bad > 0 && <span className="text-bad">, {bad} with problems (they will be skipped)</span>}</span></h2>
          <div className="card mb-4 max-h-80 overflow-auto">
            <table className="w-full text-left text-sm"><thead className="sticky top-0 bg-surface text-muted"><tr><th className="px-3 py-2">#</th><th className="px-3">Name</th><th className="px-3">Mobile</th><th className="px-3">Course</th><th className="px-3">Owner</th></tr></thead>
              <tbody className="divide-y divide-line">{data.slice(0, 200).map((d, i) => { const ok = d.full_name && d.mobile && valid(d.mobile); return (
                <tr key={i} className={ok ? '' : 'bg-bad-bg'}><td className="px-3 py-1.5 text-muted">{i + 2}</td><td className="px-3">{d.full_name || <i className="text-bad">missing</i>}</td><td className="px-3">{d.mobile}{d.mobile && !valid(d.mobile) && <span className="text-bad"> (not valid)</span>}</td><td className="px-3">{d.course}</td><td className="px-3">{d.owner_email || 'Unassigned'}</td></tr>) })}</tbody></table>
          </div>
          <button disabled={busy || !map.includes('mobile') || !map.includes('full_name')} onClick={() => start(async () => { const r = await importLeads(data); if (r?.ok) setRes(r.data as never); else setErr(r?.message ?? '') })} className={button() + ' w-full sm:w-auto'}>
            {busy ? 'Importing...' : `3. Import ${body.length - bad} leads`}</button>
          {(!map.includes('mobile') || !map.includes('full_name')) && <p className="mt-2 text-sm text-bad">Match a column to full_name and one to mobile first.</p>}
        </>
      )}
      {res && (
        <section className="card p-5">
          <h2 className="text-lg font-semibold text-ok">{res.created} leads imported</h2>
          <p className="mt-1 text-sm">{res.duplicates.length} duplicates skipped · {res.invalid.length} invalid rows skipped</p>
          {[...res.duplicates.map((d) => [d.row + 1, d.name, `Already a lead (${d.mobile})`]), ...res.invalid.map((d) => [d.row + 1, d.name, d.why])].length > 0 && (
            <button onClick={() => { const csv = 'row,name,problem\n' + [...res.duplicates.map((d) => `${d.row + 1},"${d.name}",Duplicate ${d.mobile}`), ...res.invalid.map((d) => `${d.row + 1},"${d.name}",${d.why}`)].join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'import-problems.csv'; a.click() }} className={button('secondary', 'sm') + ' mt-3'}><Download size={18} /> Download problem list</button>
          )}
          <div className="mt-4 flex gap-2"><Link href="/leads" className={button()}>Go to Leads</Link><button onClick={() => { setRows([]); setRes(null) }} className={button('secondary')}>Import another file</button></div>
        </section>
      )}
    </div>
  )
}
