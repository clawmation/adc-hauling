import 'server-only'
import { site } from '@/config/site'
import { getDictionary } from '@/i18n/get-dictionary'
import type { Deps } from './deps'
import { renderCustomerEmail } from './email/customer-email'
import { PHOTO_LINK_SECONDS, renderOwnerEmail, type EmailPhoto } from './email/owner-email'
import { signedUrl } from './photo-storage'
import { claimForNotify, markNotified, recordNotifyFailure } from './quotes-repo'

export { PHOTO_LINK_SECONDS }

export type NotifyResult = 'notified' | 'retry' | 'failed' | 'skipped'

/**
 * `<code>: <message>` for last_error, with anything shaped like an email address replaced,
 * so a sender's error text never stores the customer's address.
 */
const lastError = (code: string, message: string) =>
  `${code}: ${message.replace(/[^\s@<>"']+@[^\s@<>"']+/g, '[email]')}`.slice(0, 500)

/**
 * Takes one send attempt on a `new` request: the owner's email, then the customer's when they
 * gave an address. Both carry idempotency keys, so a retry after a partial send repeats
 * nothing the provider already accepted. `skipped` when the request is not `new` or has
 * used every attempt; `retry` or `failed` when this attempt failed.
 */
export async function notifyQuote(id: string, deps: Deps): Promise<NotifyResult> {
  const q = await claimForNotify(deps.db, id)
  if (!q) return 'skipped'

  const fail = async (code: string, message: string): Promise<NotifyResult> => {
    const status = await recordNotifyFailure(deps.db, id, lastError(code, message))
    return status === 'new' ? 'retry' : status === 'failed' ? 'failed' : 'skipped'
  }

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
    return fail('sign', err instanceof Error ? err.message : String(err))
  }

  const owner = await deps.email.send(renderOwnerEmail(q, photos, { from: deps.emailFrom, to: deps.ownerEmail }))
  if (!owner.ok) return fail('owner_email', owner.error)

  const t = (await getDictionary(q.locale)).email
  const customerEmail = renderCustomerEmail(q, t, { from: deps.emailFrom, replyTo: deps.ownerEmail, phone: site.phone.display })
  if (customerEmail) {
    const customer = await deps.email.send(customerEmail)
    if (!customer.ok) return fail('customer_email', customer.error)
  }

  await markNotified(deps.db, id, deps.now())
  return 'notified'
}
