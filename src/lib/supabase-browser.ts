import 'client-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { storageTimeoutMs } from '@/lib/photos/plan'

/** A stalled upload ends in an error the user can retry; a big one gets longer. */
function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const timeout = AbortSignal.timeout(storageTimeoutMs(init?.body))
  const signal = !init?.signal ? timeout : typeof AbortSignal.any === 'function' ? AbortSignal.any([init.signal, timeout]) : init.signal
  return fetch(input, { ...init, signal })
}

let client: SupabaseClient | null = null

/** The browser's Supabase client. It holds the publishable key only; it never signs in. */
export function getBrowserSupabase(): SupabaseClient {
  if (client) return client
  // Literal property access: Next.js inlines NEXT_PUBLIC_ variables only in this form.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if (!url) throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set')
  if (!key) throw new Error('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set')
  client = createClient(url, key, {
    global: { fetch: fetchWithTimeout },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return client
}
