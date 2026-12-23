import { ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import { button } from './ui'

/** Shown instead of an error when someone opens a section that is not for their role. */
export function BossOnly({ me, finance = false }: { me: { id: string; role: string }; finance?: boolean }) {
  return (
    <div className="mx-auto mt-6 flex max-w-lg flex-col items-center rounded-xl bg-cream px-6 py-12 text-center">
      <span className="mb-4 inline-flex size-12 items-center justify-center rounded-full bg-surface text-blue-text"><ShieldCheck size={24} /></span>
      <h1 className="text-lg font-semibold">{finance ? 'Finance details are for Admin only' : 'This section is for Admin and Manager'}</h1>
      <p className="mt-1 text-sm text-ink/75">{finance ? 'Admin can add you to the Finance & Accounts department if you need to see it.' : 'Your own work, progress and department are always here for you.'}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {me.role === 'caller' ? <><Link href={`/team/${me.id}`} className={button('primary', 'sm')}>My progress</Link><Link href="/my-department" className={button('secondary', 'sm')}>My Department</Link></> : <Link href="/departments" className={button('primary', 'sm')}>All departments</Link>}
        <Link href="/" className={button('secondary', 'sm')}>Home</Link>
      </div>
    </div>
  )
}
