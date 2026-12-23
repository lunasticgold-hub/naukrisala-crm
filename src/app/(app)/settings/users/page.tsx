import Link from 'next/link'
import { Back } from '@/components/back'
import { AddMember, MemberActions } from '@/components/member-admin'
import { SignupAdmin, type Signup } from '@/components/signup-admin'
import { Avatar, PageHead, Pill, RolePill, SamplePill } from '@/components/ui'
import { lastSeen, showPhone, targetsText, showLogin } from '@/lib/format'
import { requireAdmin } from '@/lib/session'
import { db } from '@/lib/supabase'
import type { Member } from '@/lib/types'

export const metadata = { title: 'Team members' }
const ORDER = { admin: 0, manager: 1, caller: 2 }

export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const me = await requireAdmin()
  const { add } = await searchParams
  const { data, error } = await (await db()).from('users').select('*').order('full_name').returns<Member[]>()
  if (error) throw new Error(error.message)
  const c = await db(), [{ data: waiting }, { data: open }, { data: depts }] = await Promise.all([c.from('signup_requests').select('*').order('created_at').returns<Signup[]>(), c.rpc('signup_open'), c.from('departments').select('id, name').order('name')])
  const list = [...data].sort((a, b) => Number(b.is_active) - Number(a.is_active) || ORDER[a.role] - ORDER[b.role])
  const name = Object.fromEntries(data.map((u) => [u.id, u.full_name]))
  const status = (u: Member) => (!u.is_active ? <Pill>Deactivated</Pill> : u.last_seen_at ? <Pill tone="green">Active</Pill> : <Pill tone="amber">Not logged in yet</Pill>)
  const targets = (u: Member) => (u.role === 'admin' ? '-' : targetsText(u))
  const who = (u: Member) => (
    <Link href={`/team/${u.id}`} className="flex min-h-11 min-w-0 items-center gap-3">
      <Avatar name={u.full_name} />
      <span className="min-w-0"><span className="flex items-center gap-2 font-semibold"><span className="truncate">{u.full_name}</span>{u.is_sample && <SamplePill />}</span><span className="block truncate text-sm text-muted">{showLogin(u.email)}</span></span>
    </Link>
  )
  return (
    <>
      <Back />
      <PageHead title="Team members" sub={`${data.filter((u) => u.is_active).length} active, ${data.filter((u) => !u.is_active).length} deactivated`}><AddMember bosses={data} open={add === '1'} /></PageHead>
      <SignupAdmin list={waiting ?? []} open={Boolean(open)} depts={depts ?? []} me={me.id} bosses={data.filter((u) => u.is_active && u.role !== 'caller')} />

      <ul className="space-y-3 lg:hidden">
        {list.map((u) => (
          <li key={u.id} className={`card p-4 ${u.is_active ? '' : 'opacity-75'}`}>
            {who(u)}
            <div className="mt-3 flex flex-wrap gap-1.5"><RolePill role={u.role} />{status(u)}</div>
            <dl className="mt-3 space-y-1 text-sm">
              {u.manager_id && <div className="flex gap-2"><dt className="text-muted">Reports to</dt><dd className="font-medium">{name[u.manager_id]}</dd></div>}
              {u.phone && <div className="flex gap-2"><dt className="text-muted">Mobile</dt><dd className="font-medium">{showPhone(u.phone)}</dd></div>}
              {u.role !== 'admin' && <div className="flex gap-2"><dt className="text-muted">Daily targets</dt><dd className="font-medium">{targetsText(u)}</dd></div>}
            </dl>
            <div className="mt-3 border-t border-line pt-3"><MemberActions member={u} bosses={data} isMe={u.id === me.id} /></div>
          </li>
        ))}
      </ul>

      <div className="card hidden overflow-x-auto lg:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted"><tr>{['Name', 'Role', 'Reports to', 'Daily targets', 'Status', ''].map((h) => <th key={h} scope="col" className="px-4 py-3 font-medium">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {list.map((u) => (
              <tr key={u.id} className={u.is_active ? '' : 'opacity-75'}>
                <td className="max-w-72 px-4 py-2.5">{who(u)}</td>
                <td className="px-4"><RolePill role={u.role} /></td>
                <td className="px-4">{u.manager_id ? <Link href={`/team/${u.manager_id}`} className="font-medium text-blue-text hover:underline">{name[u.manager_id]}</Link> : '-'}</td>
                <td className="px-4 tabular-nums">{targets(u)}</td>
                <td className="px-4">{status(u)}{u.is_active && u.last_seen_at && <span className="mt-1 block text-xs text-muted">{lastSeen(u.last_seen_at)}</span>}</td>
                <td className="px-2"><MemberActions member={u} bosses={data} isMe={u.id === me.id} compact /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
