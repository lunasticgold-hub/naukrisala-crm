import 'server-only'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { db } from './supabase'
import type { Member } from './types'

/** The signed-in team member. Anyone without an active profile is signed out. */
export const getMe = cache(async (): Promise<Member> => {
  const client = await db()
  const { data } = await client.auth.getUser()
  if (!data.user) redirect('/login')
  const { data: me, error } = await client.from('users').select('*').eq('id', data.user.id).maybeSingle<Member>()
  if (error) throw new Error('Could not load your profile: ' + error.message)
  if (!me) {
    const { data: waiting } = await client.from('signup_requests').select('id').eq('id', data.user.id).maybeSingle()
    redirect(waiting ? '/welcome' : '/auth/signout?reason=inactive')
  }
  return me
})

export async function requireAdmin() {
  const me = await getMe()
  if (me.role !== 'admin' || me.must_change_password) redirect('/')
  return me
}
