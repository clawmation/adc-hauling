import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireEnv } from './env'

/** Server client with the secret key: bypasses row-level security, so never send it to a browser. */
export function createServiceClient(): SupabaseClient {
  return createClient(requireEnv('NEXT_PUBLIC_SUPABASE_URL'), requireEnv('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
