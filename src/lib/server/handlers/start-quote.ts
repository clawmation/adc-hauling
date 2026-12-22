import 'server-only'
import type { PhotoExt } from '@/lib/photos/types'
import { startRequestSchema } from '@/lib/validation/quote'
import type { AppUser } from '../accounts/sessions'
import { clientIp, hashIp, newSubmitToken, tokenMatches } from '../crypto'
import type { Deps } from '../deps'
import { createUploadTargets, type UploadTarget } from '../photo-storage'
import {
  NotUploadingError,
  SlotLimitError,
  createQuote,
  getQuote,
  hitRateLimit,
  reservePhotoSlots,
} from '../quotes-repo'

/** A submit token works for 2 hours from the start of its request. */
export const SUBMIT_TOKEN_TTL_MS = 2 * 60 * 60 * 1000

/** Whether a request started at `createdAt` is still within its 2 hours. A time that can't be read never is. */
export function inTime(createdAt: string, now: Date): boolean {
  // NaN <= x is false, so an unreadable time fails this check instead of passing it.
  return now.getTime() - Date.parse(createdAt) <= SUBMIT_TOKEN_TTL_MS
}

const ERROR_STATUS = {
  invalid: 400,
  rate_limited: 429,
  token: 401,
  expired: 410,
  too_many_photos: 400,
  login: 401,
} as const

type ErrorCode = keyof typeof ERROR_STATUS

// The body names the error only: no validation details and no English text.
const fail = (error: ErrorCode) => Response.json({ error }, { status: ERROR_STATUS[error] })

/** Pickups an hour from a signed-in business, which may have many sites. */
const PICKUPS_PER_HOUR = 30

/** Reserves the next photo numbers and signs an upload for each; the browser never picks a number. */
async function reserveUploads(
  deps: Deps,
  id: string,
  photos: { ext: PhotoExt; thumb: boolean }[],
): Promise<UploadTarget[]> {
  if (photos.length === 0) return []
  const slots = await reservePhotoSlots(deps.db, id, photos.length)
  return createUploadTargets(deps.db, id, photos.map((p, i) => ({ n: slots[i], ext: p.ext, thumb: p.thumb })))
}

/**
 * POST /api/quotes.
 * - `start` opens a request (status `uploading`) and returns its id, its submit token and the
 *   signed upload targets for its photos.
 *   A `pickup` needs a signed-in business and belongs to its company from the start.
 * - `more` adds upload targets to an open request, given its submit token.
 */
export async function handleStartQuote(
  req: Request,
  deps: Deps,
  getUser: () => Promise<AppUser | null> = async () => null,
): Promise<Response> {
  // 1. The schema. It also holds the honeypot: `website` must be empty.
  const parsed = startRequestSchema.safeParse(await req.json().catch(() => undefined))
  if (!parsed.success) return fail('invalid')
  const input = parsed.data

  if (input.action === 'start') {
    const ipHash = hashIp(clientIp(req.headers), deps.ipSalt)
    const pickup = input.form === 'pickup'
    const user = pickup ? await getUser() : null
    if (pickup && !user?.companyId) return fail('login')
    // Pickups are counted apart, so a busy office doesn't use up the public form's limit.
    const allowed = pickup
      ? await hitRateLimit(deps.db, hashIp(`pickup:${clientIp(req.headers)}`, deps.ipSalt), deps.now(), PICKUPS_PER_HOUR)
      : await hitRateLimit(deps.db, ipHash, deps.now())
    if (!allowed) return fail('rate_limited')
    const { token, hash } = newSubmitToken()
    const kind = ({ quote: 'home', pickup: 'business', business_account: 'business_account' } as const)[input.form]
    const { id } = await createQuote(deps.db, { locale: input.locale, kind, tokenHash: hash, ipHash, companyId: user?.companyId ?? undefined, isDemo: user?.isDemo })
    const uploads = await reserveUploads(deps, id, input.photos)
    return Response.json({ quoteId: id, submitToken: token, uploads })
  }

  const row = await getQuote(deps.db, input.quoteId)
  if (!row || !tokenMatches(input.submitToken, row.submitTokenHash)) return fail('token')
  if (!inTime(row.createdAt, deps.now())) return fail('expired')
  if (row.status !== 'uploading') return fail('expired')
  try {
    return Response.json({ uploads: await reserveUploads(deps, row.id, input.photos) })
  } catch (e) {
    if (e instanceof SlotLimitError) return fail('too_many_photos')
    // Submitted between the status check above and the reservation.
    if (e instanceof NotUploadingError) return fail('expired')
    throw e
  }
}
