import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { EmailSender } from './email/types'
import { optionalEnv, requireEnv } from './env'
import { createServiceClient } from './supabase'
import { verifyTurnstile } from './turnstile'

/** Everything the route handlers reach outside their own code, so tests can pass their own. */
export type Deps = {
  db: SupabaseClient
  verifyTurnstile: (token: string, ip: string) => Promise<boolean>
  email: EmailSender
  now: () => Date
  ipSalt: string
  ownerEmail: string
  emailFrom: string
  heartbeatUrl: string | null
  fetchFn: typeof fetch
}

/** Until the real senders exist, every send fails, so a request stays queued for a retry. */
const notSetUpSender: EmailSender = {
  send: async () => ({ ok: false, error: 'email sender not set up yet' }),
}

/** The production wiring, from the environment. Throws, naming the variable, when one is missing. */
export function getDeps(): Deps {
  const turnstileSecret = requireEnv('TURNSTILE_SECRET_KEY')
  const fetchFn = globalThis.fetch
  return {
    db: createServiceClient(),
    verifyTurnstile: (token, ip) => verifyTurnstile(token, ip, turnstileSecret, fetchFn),
    email: notSetUpSender,
    now: () => new Date(),
    ipSalt: requireEnv('IP_HASH_SALT'),
    ownerEmail: requireEnv('OWNER_EMAIL'),
    emailFrom: requireEnv('EMAIL_FROM'),
    heartbeatUrl: optionalEnv('HEARTBEAT_URL'),
    fetchFn,
  }
}
