import 'server-only'
import { optionalEnv, requireEnv } from '../env'
import { createOutboxSender } from './outbox-sender'
import { createResendSender } from './resend-sender'
import type { EmailSender } from './types'

/** Resend when EMAIL_TRANSPORT is `resend` (then RESEND_API_KEY is required); the outbox folder otherwise. */
export function createEmailSender(): EmailSender {
  if (optionalEnv('EMAIL_TRANSPORT') === 'resend') return createResendSender(requireEnv('RESEND_API_KEY'))
  return createOutboxSender()
}
