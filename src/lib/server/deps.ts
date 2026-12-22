import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createEmailSender } from './email'
import type { EmailSender } from './email/types'
import { optionalEnv, requireEnv } from './env'
import type { RowScope } from './quotes-repo'
import { createServiceClient } from './supabase'

/** Everything the route handlers reach outside their own code, so tests can pass their own. */
export type Deps = {
  db: SupabaseClient
  /** Null while email is off: requests are saved and nothing is sent. */
  email: EmailSender | null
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
  const email = createEmailSender()
  return {
    db: createServiceClient(),
    email,
    now: () => new Date(),
    ipSalt: requireEnv('IP_HASH_SALT'),
    ownerEmail: email ? requireEnv('OWNER_EMAIL') : '',
    emailFrom: email ? requireEnv('EMAIL_FROM') : '',
    heartbeatUrl: optionalEnv('HEARTBEAT_URL'),
    fetchFn: globalThis.fetch,
    scope: { kind: 'live' },
  }
}
