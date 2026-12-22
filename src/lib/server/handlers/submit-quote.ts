import 'server-only'
import { z } from 'zod'
import { MAX_PHOTO_N } from '@/lib/photos/types'
import { issuesToFieldErrors, submitRequestSchema, type MessageKey } from '@/lib/validation/quote'
import { claimSiteForPickup, markDemoHandled } from '../accounts/customer-repo'
import type { AppUser } from '../accounts/sessions'
import { tokenMatches } from '../crypto'
import type { Deps } from '../deps'
import { notifyQuote } from '../notify'
import { listUploaded, photoPath, removeFiles, thumbPath } from '../photo-storage'
import { getQuote, submitQuote, type PhotoRecord, type SubmitColumns } from '../quotes-repo'
import { inTime } from './start-quote'

export type SubmitResult = { response: Response; afterSend: (() => Promise<unknown>) | null }

const uuid = z.uuid()

const done = (body: object, status = 200): SubmitResult => ({ response: Response.json(body, { status }), afterSend: null })
const invalid = (fields: Record<string, MessageKey>) => done({ error: 'invalid', fields }, 400)

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const orNull = (s: string) => (s === '' ? null : s)

type SubmitInput = z.infer<typeof submitRequestSchema>

/**
 * Field errors keyed by the form's field names (`zip`, not `fields.zip`). Every problem with the
 * photo list is the one key `photos`: its count message (photosMin, photosMax) when there is
 * one, otherwise `required`, as for a bad manifest entry.
 */
function fieldErrors(error: z.ZodError): Record<string, MessageKey> {
  const out: Record<string, MessageKey> = {}
  for (const [key, message] of Object.entries(issuesToFieldErrors(error))) {
    if (!/^photos(\.|$)/.test(key)) out[key.replace(/^fields\./, '')] = message
    else if (key === 'photos' && (message === 'photosMin' || message === 'photosMax')) out.photos = message
    else out.photos ??= 'required'
  }
  return out
}

/** The form's fields as columns. Kind stays `business_account` for that form (set at start). */
function toColumns(input: Exclude<SubmitInput, { form: 'pickup' }>): SubmitColumns {
  if (input.form === 'business_account') {
    const f = input.fields
    return {
      company: f.company,
      name: f.name,
      phone: f.phone,
      email: f.email,
      address: orNull(f.address),
      siteCount: f.siteCount,
      sites: orNull(f.sites),
      frequency: f.frequency,
      // the owner email labels it Material for this form
      description: orNull(f.material),
      notes: orNull(f.notes),
    }
  }
  const f = input.fields
  return {
    kind: f.kind,
    name: f.name,
    phone: f.phone,
    email: f.email,
    contactPref: f.contactPref,
    zip: f.zip,
    address: orNull(f.address),
    preferredDate: f.preferredDate ?? null,
    description: orNull(f.description),
  }
}

/**
 * POST /api/quotes/{id}/submit. Checks the token and that every photo in the manifest was
 * uploaded, saves the form and photos and sets status `new`, then removes uploads the manifest
 * left out.
 * `afterSend` sends the emails; the route runs it after the response. A repeated submit of a
 * request that already left `uploading` is a 200 with nothing to send.
 */
export async function handleSubmitQuote(
  req: Request,
  quoteId: string,
  deps: Deps,
  getUser: () => Promise<AppUser | null> = async () => null,
): Promise<SubmitResult> {
  // 1. The schema.
  const parsed = submitRequestSchema.safeParse(await req.json().catch(() => undefined))
  if (!parsed.success) return invalid(fieldErrors(parsed.error))
  const input = parsed.data

  // 2. The request. Every path below is built from row.id, the stored (lowercase) id, never the URL's.
  if (!uuid.safeParse(quoteId).success) return done({ error: 'not_found' }, 404)
  const row = await getQuote(deps.db, quoteId)
  if (!row) return done({ error: 'not_found' }, 404)

  // 3. The token, then 4. a request already submitted (a double tap or a resend) changes nothing.
  if (!tokenMatches(input.submitToken, row.submitTokenHash)) return done({ error: 'token' }, 401)
  if (row.status !== 'uploading') return done({ ok: true })

  // 5. The 2 hours since the start.
  if (!inTime(row.createdAt, deps.now())) return done({ error: 'expired' }, 410)

  // The form must be the one the request started with.
  if ((input.form === 'business_account') !== (row.kind === 'business_account')) return invalid({ form: 'required' })
  if ((input.form === 'pickup') !== (row.companyId !== null)) return invalid({ form: 'required' })

  // Each photo number must be one this request reserved, and appear once.
  const ns = input.photos.map((p) => p.n)
  if (new Set(ns).size !== ns.length || ns.some((n) => n > MAX_PHOTO_N || n >= row.photoSlots))
    return invalid({ photos: 'required' })

  // 6. Every promised file, photo and thumbnail, is in storage.
  const photos: PhotoRecord[] = input.photos.map((p) => ({
    n: p.n,
    path: photoPath(row.id, p.n, p.ext),
    thumbPath: p.thumb ? thumbPath(row.id, p.n) : null,
    width: p.width,
    height: p.height,
    bytes: p.bytes,
  }))
  const uploaded = await listUploaded(deps.db, row.id)
  const missing = photos
    .filter((p) => !uploaded.has(fileName(p.path)) || (p.thumbPath !== null && !uploaded.has(fileName(p.thumbPath))))
    .map((p) => p.n)
  if (missing.length > 0) return done({ error: 'photos_missing', missing }, 409)

  // A pickup takes its contact details from the company and its address from one of that company's sites.
  let columns: SubmitColumns
  if (input.form === 'pickup') {
    const user = await getUser()
    if (!user?.companyId || user.companyId !== row.companyId || user.isDemo !== row.isDemo) return done({ error: 'login' }, 401)
    const from = await claimSiteForPickup(deps.db, row.id, user.companyId, input.fields.siteId)
    if (!from) return invalid({ siteId: 'required' })
    columns = { ...from, description: orNull(input.fields.description), preferredDate: input.fields.preferredDate ?? null }
  } else columns = toColumns(input)

  // 7. Saved at once; false when another submit got there first.
  if (!(await submitQuote(deps.db, row.id, columns, photos, deps.now()))) return done({ ok: true })
  if (row.isDemo) await markDemoHandled(deps.db, row.id)

  // 8. Only the submit that saved deletes the files its manifest left out (photos the customer
  // removed), so a losing submit can't delete the saved photos. Best effort: the request is
  // already saved, and a leftover file only stays in its folder until the request is deleted.
  const keep = new Set(photos.flatMap((p) => (p.thumbPath ? [p.path, p.thumbPath] : [p.path])).map(fileName))
  try {
    await removeFiles(deps.db, row.id, [...uploaded].filter((name) => !keep.has(name)))
  } catch (e) {
    console.error('orphan removal failed', row.id, e instanceof Error ? e.name : typeof e)
  }

  if (row.isDemo) return done({ ok: true })

  // 9. Never rejects: a failed send stays `new` for the notify cron. Logs no customer data.
  const id = row.id
  const afterSend = () =>
    notifyQuote(id, deps).catch((e) => console.error('notifyQuote failed', id, e instanceof Error ? e.name : typeof e))
  return { response: Response.json({ ok: true }), afterSend }
}
