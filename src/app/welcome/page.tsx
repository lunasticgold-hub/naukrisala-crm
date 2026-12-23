import { redirect } from 'next/navigation'
import { AuthCard } from '@/components/auth-card'
import { button } from '@/components/ui'
import { showLogin } from '@/lib/format'
import { db } from '@/lib/supabase'

export const metadata = { title: 'Welcome' }
export const dynamic = 'force-dynamic'
/** Logged in, but not in a team yet. */
export default async function Page() {
  const c = await db(), { data: u } = await c.auth.getUser()
  if (!u.user) redirect('/login')
  const { data: r } = await c.from('signup_requests').select('full_name, email').eq('id', u.user.id).maybeSingle()
  if (!r) redirect('/')
  return (
    <AuthCard title={`Welcome, ${r.full_name.split(' ')[0]}`}>
      <p>Your account is ready and you are logged in. The Admin now adds you to your department. After that, your tasks and pages open here.</p>
      <p className="mt-3 rounded-lg bg-tint p-3 text-sm">Your login: <b className="break-all">{showLogin(r.email)}</b></p>
      <a href="/welcome" className={button('primary') + ' mt-5 w-full'}>Check again</a>
      <form action="/auth/signout" method="post"><button className={button('ghost', 'sm') + ' mt-2 w-full'}>Log out</button></form>
    </AuthCard>
  )
}
