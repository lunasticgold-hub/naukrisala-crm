import { createClient } from '@supabase/supabase-js'
import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/env'

// Website forms and Google Sheets post new leads here. The key is checked inside the database (only its hash is stored).
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type, x-api-key' }
const FIELDS = ['full_name', 'mobile', 'whatsapp', 'email', 'city', 'course', 'source', 'source_url', 'notes', 'idempotency_key', 'website', 'hp'] as const
const ALIASES: Record<string, (typeof FIELDS)[number]> = { name: 'full_name', fullname: 'full_name', phone: 'mobile', mobile_number: 'mobile', phone_number: 'mobile', message: 'notes', page: 'source_url', url: 'source_url' }

// The website writes long course names; the CRM uses short ones.
const COURSES: [RegExp, string][] = [[/aml|kyc/i, 'AML & KYC'], [/sap/i, 'SAP FICO'], [/service\s?now/i, 'ServiceNow'], [/data science/i, 'Data Science & AI'], [/\bstom\b/i, 'STOM'], [/power\s?bi/i, 'Power BI'], [/data analyst/i, 'Data Analyst'], [/workday/i, 'Workday'],
  [/python/i, 'Full Stack Python'], [/java/i, 'Full Stack Java'], [/testing|\bqa\b/i, 'Software Testing'], [/investment bank|ib op/i, 'IB Operations'], [/web dev/i, 'Web Development'], [/\.net/i, '.NET'], [/database/i, 'Database & BI'], [/not sure/i, 'Not sure yet']]

export function OPTIONS() { return new Response(null, { status: 204, headers: cors }) }

export async function POST(req: Request) {
  const url = new URL(req.url)
  const key = req.headers.get('x-api-key') ?? url.searchParams.get('key')
  if (!key) return Response.json({ ok: false, error: 'Missing key' }, { status: 401, headers: cors })
  let raw: Record<string, unknown> = {}
  try {
    const type = req.headers.get('content-type') ?? ''
    raw = type.includes('json') ? await req.json() : Object.fromEntries((await req.formData()).entries())
  } catch { return Response.json({ ok: false, error: 'Send JSON or form fields' }, { status: 400, headers: cors }) }
  const p: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    const f = (FIELDS as readonly string[]).includes(k) ? k : ALIASES[k.toLowerCase().replace(/[\s-]+/g, '_')]
    if (f && typeof v === 'string' && v.trim()) p[f] = v.trim().slice(0, 2000)
  }
  if (p.course) p.course = COURSES.find(([re]) => re.test(p.course))?.[1] ?? p.course
  if (!p.source_url && req.headers.get('referer')) p.source_url = req.headers.get('referer')!.slice(0, 500)
  const anon = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || null
  const { data, error } = await anon.rpc('webhook_lead', { p_token: key, p, p_ip: ip })
  if (error) return Response.json({ ok: false, error: error.code === '42501' ? 'Wrong key' : error.code === 'P0001' ? error.message : 'Could not save the lead. Please try again.' }, { status: error.code === '42501' ? 401 : error.hint === 'rate' ? 429 : 400, headers: cors })
  return Response.json({ ok: true, ...(data as object) }, { headers: cors })
}
