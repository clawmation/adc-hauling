import 'server-only'
import { Resend } from 'resend'
import type { EmailSender } from './types'

/** The part of the Resend client this sender uses; tests pass a fake. */
export type ResendEmails = Pick<Resend['emails'], 'send'>

/**
 * Sends through Resend. The idempotency key goes with every send, so a retry within
 * Resend's 24-hour window never sends the same email twice.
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
        // Resend keeps a key only for a send that succeeded, and answers a different body under
        // that key with invalid_idempotent_request. A retry re-signs the photo links, so its owner
        // email differs from the one already sent: that email is out, which counts as sent.
        if (error?.name === 'invalid_idempotent_request') return { ok: true }
        return error ? { ok: false, error: error.message } : { ok: true }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}
