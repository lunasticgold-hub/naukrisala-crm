import Link from 'next/link'
import { AuditList, type AuditRow } from '@/components/audit-list'
import { Back } from '@/components/back'
import { button, PageHead } from '@/components/ui'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Audit log' }
const SIZE = 50

export default async function Page({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  await requireAdmin()
  const before = Number((await searchParams).before) || undefined
  const client = await db()
  let query = client.from('audit_log').select('*').order('id', { ascending: false }).limit(SIZE + 1)
  if (before) query = query.lt('id', before)
  const [{ data: rows, error }, { data: users }] = await Promise.all([query.returns<AuditRow[]>(), client.from('users').select('id, full_name')])
  if (error) throw new Error(error.message)
  const page = rows.slice(0, SIZE)
  return (
    <>
      <Back />
      <PageHead title="Audit log" sub="Every change is saved here. No one can edit or delete it." />
      {page.length ? <AuditList rows={page} names={Object.fromEntries((users ?? []).map((u) => [u.id, u.full_name]))} /> : <p className="card p-5 text-sm text-muted">Nothing older than this.</p>}
      <div className="mt-4 flex gap-2">
        {before && <Link href="/settings/audit" className={button('secondary', 'sm')}>Newest</Link>}
        {rows.length > SIZE && <Link href={`/settings/audit?before=${page[SIZE - 1].id}`} className={button('secondary', 'sm')}>Older changes</Link>}
      </div>
    </>
  )
}
