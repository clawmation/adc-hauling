import type { EmailSender, OutgoingEmail } from '@/lib/server/email/types'

/** The error a send fails with, or null to accept it. A function picks per email. */
type FailWith = string | null | ((e: OutgoingEmail) => string | null)

export type MemorySender = EmailSender & {
  /** Every email it was asked to send, accepted or not. */
  tried: OutgoingEmail[]
  /** The emails it accepted. */
  sent: OutgoingEmail[]
  /** Settable at any time. */
  failWith: FailWith
}

/** An email sender that sends nothing: it records each email, and fails while `failWith` says so. */
export function createMemorySender(opts: { failWith?: FailWith } = {}): MemorySender {
  const sender: MemorySender = {
    tried: [],
    sent: [],
    failWith: opts.failWith ?? null,
    async send(e) {
      sender.tried.push(e)
      const error = typeof sender.failWith === 'function' ? sender.failWith(e) : sender.failWith
      if (error) return { ok: false, error }
      sender.sent.push(e)
      return { ok: true }
    },
  }
  return sender
}
