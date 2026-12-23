import { Back } from '@/components/back'
import { BrainAiSettings, type Report } from '@/components/brain-ai-settings'
import { PageHead } from '@/components/ui'
import { cost, MODELS, serverSecret, type ModelId } from '@/lib/brain-ai'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Brain AI' }
export const dynamic = 'force-dynamic'
// A typical message: 9,000 tokens read (half of them from cache) and 700 written.
const typical = { tokens_in: 4000, cache_read: 4000, cache_write: 1000, tokens_out: 700 }
export default async function Page() {
  await requireAdmin()
  const c = await db(); const secret = serverSecret()
  const [{ data: r }, { data: s }] = await Promise.all([c.rpc('ai_usage_report'), c.rpc('ai_status', { p_secret: secret })])
  return (
    <div className="mx-auto max-w-3xl">
      <Back />
      <PageHead title="Brain AI" sub="Ask Brain runs on the Claude API. You control the model, the limits and the money." />
      <BrainAiSettings r={r as Report} hasKey={Boolean(secret)} connected={Boolean((s as { connected?: boolean } | null)?.connected)} models={(Object.keys(MODELS) as ModelId[]).map((id) => ({ id, label: MODELS[id].label, perMsg: cost(id, typical) }))} />
    </div>
  )
}
