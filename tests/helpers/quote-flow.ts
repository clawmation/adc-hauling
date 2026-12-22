import { handleStartQuote } from '@/lib/server/handlers/start-quote'
import { BUCKET, type UploadTarget } from '@/lib/server/photo-storage'
import type { PhotoManifestEntry } from '@/lib/validation/quote'
import { anon, db, marker, track } from './db'
import { post, testDeps } from './deps'

/** A 1x1 JPEG. */
export const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
)

/** Quote form fields as the browser sends them. */
export const quoteFields = {
  kind: 'business',
  description: 'Old drywall and two doors',
  zip: '02134',
  preferredDate: '',
  name: 'Test Lan',
  phone: '(555) 555-0100',
  email: 'lan@example.com',
  address: '',
  contactPref: 'text',
}

/** Business account fields as the browser sends them. */
export const businessFields = {
  company: 'Acme Remodeling',
  name: 'Pat Kim',
  phone: '555-555-0100',
  email: 'pat@example.com',
  address: '',
  siteCount: 3,
  sites: 'Three job sites in San Jose',
  frequency: 'weekly',
  material: 'Drywall and wood',
  notes: '',
}

const startDeps = testDeps()

/**
 * Sets the row's ip_hash to this run's marker, so the stale-row sweep can find it if the run
 * is killed. Handler rows otherwise carry a real HMAC hash, which the sweep never matches.
 */
export async function tagAsTest(id: string): Promise<void> {
  await db.from('quote_requests').update({ ip_hash: `${marker}:handler` }).eq('id', id).throwOnError()
}

/**
 * Moves a submitted row's `submitted_at` to 2999, so the notify cron never sees it even if
 * this run is killed before cleanup. For tests that end with a `new` row without sending.
 */
export async function quarantine(id: string): Promise<void> {
  await db.from('quote_requests').update({ submitted_at: '2999-01-01T00:00:00Z' }).eq('id', id).throwOnError()
}

/** The content type for an upload, from the path's extension (as the browser must, not from a File). */
const contentType = (path: string) => {
  const ext = path.slice(path.lastIndexOf('.') + 1)
  return `image/${ext === 'jpg' ? 'jpeg' : ext}`
}

/**
 * Starts a request through the real start handler with `count` JPEG photos (each with a
 * thumbnail), tags and tracks its row, then uploads a 1x1 JPEG to every signed target
 * with the publishable key, as the browser does.
 */
export async function startAndUpload(
  count: number,
  form: 'quote' | 'business_account' = 'quote',
): Promise<{ quoteId: string; submitToken: string; uploads: UploadTarget[] }> {
  const photos = Array.from({ length: count }, () => ({ ext: 'jpg', thumb: true }))
  const res = await handleStartQuote(
    post({ action: 'start', form, locale: 'en', turnstileToken: 't', website: '', photos }),
    startDeps,
  )
  expect(res.status).toBe(200)
  const started = (await res.json()) as { quoteId: string; submitToken: string; uploads: UploadTarget[] }
  track(started.quoteId)
  await tagAsTest(started.quoteId)
  const bucket = anon.storage.from(BUCKET)
  for (const u of started.uploads) {
    for (const [path, token] of [[u.path, u.token], [u.thumbPath, u.thumbToken]]) {
      if (!path || !token) continue
      const { error } = await bucket.uploadToSignedUrl(path, token, JPEG, { contentType: contentType(path) })
      expect(error).toBeNull()
    }
  }
  return started
}

/** The manifest the browser reports for these uploads. */
export function manifest(uploads: UploadTarget[]): PhotoManifestEntry[] {
  return uploads.map((u) => ({
    n: u.n,
    ext: u.path.slice(u.path.lastIndexOf('.') + 1) as PhotoManifestEntry['ext'],
    thumb: u.thumbPath !== null,
    width: 1,
    height: 1,
    bytes: JPEG.length,
  }))
}

/**
 * A submit POST. Objects get the quote form and its fields by default (the business fields
 * when `form` is `business_account`); a string is sent as is.
 */
export function submitReq(body: Record<string, unknown> | string): Request {
  const json =
    typeof body === 'string'
      ? body
      : JSON.stringify({
          form: 'quote',
          fields: body.form === 'business_account' ? businessFields : quoteFields,
          ...body,
        })
  return new Request('http://localhost/api/quotes/id/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: json,
  })
}
