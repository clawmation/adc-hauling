import 'server-only'
import { Resend } from 'resend'
import type { EmailSender, OutgoingEmail } from './types'

/** The part of the Resend client this sender uses; tests pass a fake. */
export type ResendEmails = Pick<Resend['emails'], 'send'>

/** A send that has not answered by then counts as failed, so a hung call can't hold a cron run or outlive the claim lease. */
const SEND_TIMEOUT_MS = 20_000

type SendResult = Awaited<ReturnType<EmailSender['send']>>

/**
 * Sends through Resend, with the email's idempotency key. Any error, including a 409 for a
 * reused key, is a failed send: a 409 does not prove the email went out. So is a send with no
 * answer in 20 seconds (`timeout`); it may still go out, and a retry may then send it twice.
 */
export function createResendSender(apiKey: string, emails: ResendEmails = new Resend(apiKey).emails): EmailSender {
  async function attempt(e: OutgoingEmail): Promise<SendResult> {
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
  }

  return {
    async send(e) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<SendResult>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, error: 'timeout' }), SEND_TIMEOUT_MS)
      })
      try {
        return await Promise.race([attempt(e), timeout])
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
