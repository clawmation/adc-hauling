import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import type { Deps } from './deps'
import { renderCustomerEmail } from './email/customer-email'
import { PHOTO_LINK_SECONDS, renderOwnerEmail, type EmailPhoto } from './email/owner-email'
import { signedUrl } from './photo-storage'
import {
  claimForNotify,
  getQuote,
  markEmailSent,
  markNotified,
  recordNotifyFailure,
  type QuoteStatus,
} from './quotes-repo'

export { PHOTO_LINK_SECONDS }

export type NotifyResult = 'notified' | 'retry' | 'failed' | 'skipped'

/** What a stored status means for this attempt; null (not `new`, or no such request) is `skipped`. */
const OUTCOME: Record<QuoteStatus, NotifyResult> = {
  new: 'retry',
  failed: 'failed',
  notified: 'notified',
  uploading: 'skipped',
}
const outcome = (status: QuoteStatus | null): NotifyResult => (status ? OUTCOME[status] : 'skipped')

/** The request's stored outcome, for when it stopped being `new` while this attempt ran. */
async function storedOutcome(db: SupabaseClient, id: string): Promise<NotifyResult> {
  return outcome((await getQuote(db, id))?.status ?? null)
}

/**
 * `<code>: <message>` for last_error, with anything shaped like an email address replaced,
 * so a sender's error text never stores the customer's address.
 */
const lastError = (code: string, message: string) =>
  `${code}: ${message.replace(/[^\s@<>"']+@[^\s@<>"']+/g, '[email]')}`.slice(0, 500)

/**
 * Takes one send attempt on a `new` request: the owner's email, then the customer's when they
 * gave an address. Each email is sent only if no earlier attempt sent it, and is recorded as
 * sent before the next step. `skipped` when email is off, or the request is not `new`, has used every attempt,
 * or another sender holds it; `retry` or `failed` when this attempt failed.
 */
export async function notifyQuote(id: string, deps: Deps): Promise<NotifyResult> {
  const sender = deps.email
  if (!sender) return 'skipped'
  const q = await claimForNotify(deps.db, id, deps.now())
  if (!q) return 'skipped'

  const fail = async (error: string) => outcome(await recordNotifyFailure(deps.db, id, error))

  try {
    if (!q.ownerNotifiedAt) {
      let photos: EmailPhoto[]
      try {
        photos = await Promise.all(
          q.photos.map(async (p) => ({
            n: p.n,
            fullUrl: await signedUrl(deps.db, p.path, PHOTO_LINK_SECONDS),
            thumbUrl: p.thumbPath ? await signedUrl(deps.db, p.thumbPath, PHOTO_LINK_SECONDS) : null,
          })),
        )
      } catch (err) {
        return await fail(lastError('sign', err instanceof Error ? err.message : String(err)))
      }
      const sent = await sender.send(renderOwnerEmail(q, photos, { from: deps.emailFrom, to: deps.ownerEmail }))
      if (!sent.ok) return await fail(lastError('owner_email', sent.error))
      if (!(await markEmailSent(deps.db, id, 'owner', deps.now()))) return await storedOutcome(deps.db, id)
    }

    if (!q.customerNotifiedAt) {
      const t = (await getDictionary(q.locale)).email
      const email = renderCustomerEmail(q, t, { from: deps.emailFrom, replyTo: deps.ownerEmail, phone: site.phone })
      if (email) {
        const sent = await sender.send(email)
        if (!sent.ok) return await fail(lastError('customer_email', sent.error))
        if (!(await markEmailSent(deps.db, id, 'customer', deps.now()))) return await storedOutcome(deps.db, id)
      }
    }

    return (await markNotified(deps.db, id, deps.now())) ? 'notified' : await storedOutcome(deps.db, id)
  } catch (e) {
    // The message could hold anything, so only the code is stored, and only the error's name
    // (and its code, if it has one) is logged.
    const code = typeof (e as { code?: unknown })?.code === 'string' ? (e as { code: string }).code : null
    console.error('notify internal', id, e instanceof Error ? e.name : typeof e, ...(code ? [code] : []))
    return fail('internal')
  }
}
