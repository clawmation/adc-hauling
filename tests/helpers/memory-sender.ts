import type { EmailSender, OutgoingEmail } from '@/lib/server/email/types'

/** An email sender that sends nothing and records every email in `sent`. */
export function createMemorySender(): EmailSender & { sent: OutgoingEmail[] } {
  const sent: OutgoingEmail[] = []
  return {
    sent,
    async send(e) {
      sent.push(e)
      return { ok: true }
    },
  }
}
