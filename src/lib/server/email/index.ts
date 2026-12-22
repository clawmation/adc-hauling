import 'server-only'
import { optionalEnv, requireEnv } from '../env'
import { createOutboxSender } from './outbox-sender'
import { createResendSender } from './resend-sender'
import type { EmailSender } from './types'

/**
 * Picks the sender from EMAIL_TRANSPORT, which must be exactly `resend` or `outbox`.
 * Unset means `outbox`, except in Vercel production, which only takes `resend`. Anything
 * else throws, naming the variable but not its value, so a typo can't send mail nowhere.
 */
export function createEmailSender(): EmailSender {
  const transport = optionalEnv('EMAIL_TRANSPORT')
  if (transport === 'resend') return createResendSender(requireEnv('RESEND_API_KEY'))
  // Set by Vercel on every deployment; production is the live site.
  if (process.env.VERCEL_ENV === 'production') throw new Error('EMAIL_TRANSPORT must be resend in production')
  if (transport === 'outbox' || transport === null) return createOutboxSender()
  throw new Error('EMAIL_TRANSPORT must be resend or outbox')
}
