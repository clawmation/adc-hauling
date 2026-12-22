import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createEmailSender } from './email'
import type { EmailSender } from './email/types'
import { optionalEnv, requireEnv } from './env'
import type { RowScope } from './quotes-repo'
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
  /** The rows the crons' bulk queries may touch. */
  scope: RowScope
}

/** The production wiring, from the environment. Throws, naming the variable, when one is missing. */
export function getDeps(): Deps {
  const turnstileSecret = requireEnv('TURNSTILE_SECRET_KEY')
  const fetchFn = globalThis.fetch
  return {
    db: createServiceClient(),
    verifyTurnstile: (token, ip) => verifyTurnstile(token, ip, turnstileSecret, fetchFn),
    email: createEmailSender(),
    now: () => new Date(),
    ipSalt: requireEnv('IP_HASH_SALT'),
    ownerEmail: requireEnv('OWNER_EMAIL'),
    emailFrom: requireEnv('EMAIL_FROM'),
    heartbeatUrl: optionalEnv('HEARTBEAT_URL'),
    fetchFn,
    scope: { kind: 'live' },
  }
}
