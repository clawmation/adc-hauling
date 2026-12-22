export type OutgoingEmail = {
  to: string
  from: string
  replyTo?: string
  subject: string
  html: string
  text: string
  attachments?: { path: string; filename: string; contentId: string }[]
  idempotencyKey: string
}

export interface EmailSender {
  send(e: OutgoingEmail): Promise<{ ok: true } | { ok: false; error: string }>
}
