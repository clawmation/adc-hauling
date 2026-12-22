import 'server-only'
import { optionalEnv, requireEnv } from '../env'
import { createOutboxSender } from './outbox-sender'
import { createResendSender } from './resend-sender'
import type { EmailSender } from './types'

/**
 * Picks the sender from EMAIL_TRANSPORT, which must be exactly `resend` or `outbox`.
 * Unset means `outbox`, except in Vercel production, where it means email is off (null). Anything
 * else throws, naming the variable but not its value, so a typo can't send mail nowhere.
 */
export function createEmailSender(): EmailSender | null {
  const transport = optionalEnv('EMAIL_TRANSPORT')
  if (transport === 'resend') return createResendSender(requireEnv('RESEND_API_KEY'))
  // Set by Vercel on every deployment; production is the live site.
  if (process.env.VERCEL_ENV === 'production') {
    if (transport === null) return null
    throw new Error('EMAIL_TRANSPORT must be resend in production, or unset while email is off')
  }
  if (transport === 'outbox' || transport === null) return createOutboxSender()
  throw new Error('EMAIL_TRANSPORT must be resend or outbox')
}
