/** The rules of the WhatsApp job alerts, exactly as in the website's tools/send_job_alerts.py. Change them there and here together, never here alone. */
export const MAX_JOBS = 5, NEW_WITHIN_DAYS = 3
export const TRACK_LABELS: Record<string, string> = {
  'aml-kyc': 'AML & KYC Analyst', 'data-science-ai': 'Data Science & AI', 'data-analyst': 'Data Analyst', 'power-bi': 'Power BI Developer', 'python-fullstack': 'Full Stack Python', 'java-fullstack': 'Full Stack Java',
  'web-dev': 'Web Development', dotnet: '.NET Developer', servicenow: 'ServiceNow Developer', workday: 'Workday Consultant', 'sap-fico': 'SAP FICO', dbi: 'Database & BI', 'ib-operations': 'Investment Banking Operations',
  'qa-testing': 'Software Testing (QA)', stom: 'STOM', android: 'Android Developer', general: 'General',
}
export const trackLabel = (t: string) => TRACK_LABELS[t] ?? t
/** A row of jobs.json, only the fields used. */
export type FeedJob = { id?: string | number; title?: string | null; company?: string | null; city?: string | null; location?: string | null; direct_url?: string | null; url?: string | null; course?: string | null; posted_at?: string | null }
export type Job = { id: string; title: string; company: string; location: string; url: string }
export type FreshJob = Job & { course: string | null; posted_at: string }
export type Signup = { id: number; name: string; whatsapp: string; track: string; created_at: string; opted_out: boolean }
/** One person and track. `ids` are all their signup rows, because the send history belongs to a row. */
export type Group = { alert_id: number; ids: number[]; name: string; whatsapp: string; track: string; joined: string; active: boolean }
export type QueueRow = { alert_id: number; name: string; whatsapp: string; track: string; jobs: Job[]; message: string }

/** Posted within the last 3 days, newest first (equal times keep the order of the file). `day` is today in India. */
export function freshJobs(jobs: FeedJob[], day: string): FreshJob[] {
  const cutoff = new Date(new Date(day + 'T00:00:00Z').getTime() - NEW_WITHIN_DAYS * 864e5).toISOString().slice(0, 10)
  return jobs.filter((j) => (j.posted_at || '').slice(0, 10) >= cutoff).sort((a, b) => { const x = a.posted_at || '', y = b.posted_at || ''; return x < y ? 1 : x > y ? -1 : 0 })
    .map((j) => ({ id: String(j.id), title: (j.title || '').trim(), company: (j.company || '').trim(), location: j.city || j.location || 'India', url: j.direct_url || j.url || '', course: j.course ?? null, posted_at: j.posted_at || '' }))
}
/** Same number and same track = one person in the queue. The oldest active signup stands for them. */
export function groupSignups(rows: Signup[]): Group[] {
  const m = new Map<string, Signup[]>()
  for (const r of [...rows].sort((a, b) => a.id - b.id)) m.set(`${r.whatsapp}|${r.track}`, [...(m.get(`${r.whatsapp}|${r.track}`) ?? []), r])
  return [...m.values()].map((l) => { const s = l.find((r) => !r.opted_out) ?? l[0]; return { alert_id: s.id, ids: l.map((r) => r.id), name: s.name, whatsapp: s.whatsapp, track: s.track, joined: l[0].created_at, active: l.some((r) => !r.opted_out) } }).sort((a, b) => a.alert_id - b.alert_id)
}
export const matchJobs = (g: Pick<Group, 'track'>, fresh: FreshJob[], already: Set<string>): Job[] =>
  fresh.filter((j) => (g.track === 'general' || j.course === g.track) && !already.has(j.id)).slice(0, MAX_JOBS).map(({ id, title, company, location, url }) => ({ id, title, company, location, url }))
export const alertMessage = (name: string, track: string, jobs: Job[]) =>
  `Hi ${name.trim().split(/\s+/)[0]}, new ${trackLabel(track)} openings on NaukriSala:\n${jobs.map((j) => `- ${j.title} at ${j.company} (${j.location})\n  ${j.url}`).join('\n')}\nMore on naukrisala.in/jobs. Reply STOP to stop alerts.`
export const waLink = (whatsapp: string, message: string) => `https://wa.me/91${whatsapp}?text=${encodeURIComponent(message)}`
/** Today's rows: who gets what, and who has nothing new. `sent` = job ids already recorded per signup row. */
export function buildQueue(groups: Group[], fresh: FreshJob[], sent: Map<number, string[]>) {
  const rows: QueueRow[] = [], none: { whatsapp: string; track: string }[] = []
  for (const g of groups) {
    if (!g.active) continue
    const jobs = matchJobs(g, fresh, new Set(g.ids.flatMap((i) => sent.get(i) ?? [])))
    if (jobs.length) rows.push({ alert_id: g.alert_id, name: g.name, whatsapp: g.whatsapp, track: g.track, jobs, message: alertMessage(g.name, g.track, jobs) }); else none.push({ whatsapp: g.whatsapp, track: g.track })
  }
  return { rows, none }
}

export type QueueItem = { id: string; name: string; track: string; jobs: Job[]; message: string; status: 'pending' | 'claimed' | 'sent' | 'skipped' | 'failed'; claimed_by: string | null; claimed_at: string | null; mine: boolean; link: string | null; opened_by: string | null; opened_at: string | null; opened_mine: boolean; sent_by: string | null; sent_at: string | null; skipped_by: string | null; skipped_at: string | null; skip_reason: string | null }
export type Today = { day: string; settings: { live_from: string | null; test_alert_id: number | null; live: boolean }; run: { at: string; by_name: string; added: number; no_jobs: number; test: boolean } | null; items: QueueItem[] }
export type Subscriber = { alert_id: number; name: string; whatsapp: string; track: string; joined: string; signups: number; active: boolean; last_sent: string | null; digests: number }
export type HistoryItem = { id: string; name: string; track: string; count: number; message: string; status: QueueItem['status']; by: string | null; at: string | null; reason: string | null }
