import 'server-only'
import { Resend } from 'resend'
import type { EmailSender } from './types'

/** The part of the Resend client this sender uses; tests pass a fake. */
export type ResendEmails = Pick<Resend['emails'], 'send'>

/**
 * Sends through Resend, with the email's idempotency key. Any error, including a 409 for a
 * reused key, is a failed send: a 409 does not prove the email went out.
 */
export function createResendSender(apiKey: string, emails: ResendEmails = new Resend(apiKey).emails): EmailSender {
  return {
    async send(e) {
      try {
        const { error } = await emails.send(
          {
            from: e.from,
            to: e.to,
            replyTo: e.replyTo,
            subject: e.subject,
            html: e.html,
            text: e.text,
            attachments: e.attachments,
          },
          { idempotencyKey: e.idempotencyKey },
        )
        return error ? { ok: false, error: error.message } : { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}
