import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { SUPABASE_KEY, SUPABASE_URL } from './env'

/** Acts as the signed-in person, so every query passes through row-level security. */
export async function db() {
  const jar = await cookies()
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => jar.set(name, value, options))
        } catch {
          // Pages cannot write cookies. proxy.ts refreshes the session instead.
        }
      },
    },
  })
}

/** Full access. Only for login accounts and first setup, and only after the caller's rights are checked. */
