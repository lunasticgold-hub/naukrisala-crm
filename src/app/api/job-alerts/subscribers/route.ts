import { fail, json, sender, subscribers } from '@/lib/job-alerts-server'
export async function GET() { try { await sender(); return json({ list: await subscribers() }) } catch (e) { return fail(e) } }
