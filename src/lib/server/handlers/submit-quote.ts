import 'server-only'
import { z } from 'zod'
import { issuesToFieldErrors, submitRequestSchema, type MessageKey } from '@/lib/validation/quote'
import { tokenMatches } from '../crypto'
import type { Deps } from '../deps'
import { notifyQuote } from '../notify'
import { listUploaded, photoPath, removeFiles, thumbPath } from '../photo-storage'
import { getQuote, submitQuote, type PhotoRecord, type SubmitColumns } from '../quotes-repo'
import { inTime } from './start-quote'

export type SubmitResult = { response: Response; afterSend: (() => Promise<unknown>) | null }

/** Photo numbers run from 0 to 29 (reserve_photo_slots hands out at most 30). */
const MAX_PHOTO_N = 29
const uuid = z.uuid()

const done = (body: object, status = 200): SubmitResult => ({ response: Response.json(body, { status }), afterSend: null })
const invalid = (fields: Record<string, MessageKey>) => done({ error: 'invalid', fields }, 400)

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const orNull = (s: string) => (s === '' ? null : s)

type SubmitInput = z.infer<typeof submitRequestSchema>

/** The form's fields as columns. Kind stays `business_account` for that form (set at start). */
function toColumns(input: SubmitInput): SubmitColumns {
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
    description: f.description,
  }
}

/**
 * POST /api/quotes/{id}/submit. Checks the token, that every photo in the manifest was uploaded,
 * removes uploads the manifest left out, then saves the form and photos and sets status `new`.
 * `afterSend` sends the emails; the route runs it after the response. A repeated submit of a
 * request that already left `uploading` is a 200 with nothing to send.
 */
export async function handleSubmitQuote(req: Request, quoteId: string, deps: Deps): Promise<SubmitResult> {
  // 1. The schema. Field errors are keyed by the form's field names, e.g. `zip`.
  const parsed = submitRequestSchema.safeParse(await req.json().catch(() => undefined))
  if (!parsed.success) {
    const fields = issuesToFieldErrors(parsed.error)
    return invalid(Object.fromEntries(Object.entries(fields).map(([k, v]) => [k.replace(/^fields\./, ''), v])))
  }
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

  // 7. Files the manifest left out (photos the customer removed) are deleted.
  const keep = new Set(photos.flatMap((p) => (p.thumbPath ? [p.path, p.thumbPath] : [p.path])).map(fileName))
  await removeFiles(deps.db, row.id, [...uploaded].filter((name) => !keep.has(name)))

  // 8. Saved at once; false when another submit got there first.
  if (!(await submitQuote(deps.db, row.id, toColumns(input), photos, deps.now()))) return done({ ok: true })

  // 9. Never rejects: a failed send stays `new` for the notify cron. Logs no customer data.
  const id = row.id
  const afterSend = () =>
    notifyQuote(id, deps).catch((e) => console.error('notifyQuote failed', id, e instanceof Error ? e.name : typeof e))
  return { response: Response.json({ ok: true }), afterSend }
}
