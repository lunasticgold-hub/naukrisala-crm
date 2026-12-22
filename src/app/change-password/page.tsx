import { cookies } from 'next/headers'
import { AuthCard } from '@/components/auth-card'
import { ChangePasswordForm } from '@/components/auth-forms'
import { button } from '@/components/ui'
import { getMe } from '@/lib/session'

export const metadata = { title: 'Choose a new password' }
export default async function Page() {
  const me = await getMe()
  const recovery = Boolean((await cookies()).get('crm_recovery'))
  return (
    <AuthCard title={me.must_change_password ? `Welcome, ${me.full_name.split(' ')[0]}. Choose your own password` : 'Choose a new password'}>
      <ChangePasswordForm askCurrent={!me.must_change_password && !recovery} />
      {me.must_change_password
        ? <form action="/auth/signout" method="post"><button className={button('ghost', 'sm') + ' mt-2 w-full'}>Log out</button></form>
        : <a href="/" className={button('ghost', 'sm') + ' mt-2 w-full'}>Go to Home</a>}
    </AuthCard>
  )
}
