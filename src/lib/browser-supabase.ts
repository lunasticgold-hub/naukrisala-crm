'use client'
import { createBrowserClient } from '@supabase/ssr'
import { SUPABASE_KEY, SUPABASE_URL } from './env'

let client: ReturnType<typeof createBrowserClient> | null = null
/** Signed-in browser client, used only for direct file uploads (row-level security still applies). */
export const browserDb = () => (client ??= createBrowserClient(SUPABASE_URL, SUPABASE_KEY))
