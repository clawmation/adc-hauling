import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Locale } from '@/i18n/locales'
import type { BusinessAccountFields, QuoteFields } from '@/lib/validation/quote'

export type QuoteKind = 'home' | 'business' | 'business_account'
export type QuoteStatus = 'uploading' | 'new' | 'notified' | 'failed'

/** A `quote_requests` row with camelCase keys. Timestamps are ISO strings; `preferredDate` is YYYY-MM-DD. */
export type QuoteRow = {
  id: string
  createdAt: string
  submittedAt: string | null
  locale: Locale
  kind: QuoteKind
  status: QuoteStatus
  submitTokenHash: string
  photoSlots: number
  name: string | null
  phone: string | null
  email: string | null
  contactPref: QuoteFields['contactPref'] | null
  zip: string | null
  address: string | null
  preferredDate: string | null
  description: string | null
  company: string | null
  siteCount: number | null
  sites: string | null
  frequency: BusinessAccountFields['frequency'] | null
  notes: string | null
  notifyAttempts: number
  lastError: string | null
  notifiedAt: string | null
  ipHash: string | null
}

export type PhotoRecord = {
  n: number
  path: string
  thumbPath: string | null
  width: number | null
  height: number | null
  bytes: number
}

export type SubmitColumns = Partial<
  Pick<
    QuoteRow,
    | 'kind' | 'name' | 'phone' | 'email' | 'contactPref' | 'zip' | 'address' | 'preferredDate'
    | 'description' | 'company' | 'siteCount' | 'sites' | 'frequency' | 'notes'
  >
>

export const MAX_NOTIFY_ATTEMPTS = 5
const STARTS_PER_HOUR = 5
const HOUR = 3_600_000
const PHOTO_COLUMNS = 'n, path, thumb_path, width, height, bytes'
/** Postgres invalid_text_representation, e.g. an id that is not a uuid. */
const INVALID_TEXT = '22P02'
/** Raised by reserve_photo_slots (migration 20261221010000_tighten). */
const SLOT_LIMIT = 'P0030'
const NOT_UPLOADING = 'P0031'

export class SlotLimitError extends Error {
  constructor() {
    super('A quote request can reserve at most 30 photo slots')
    this.name = 'SlotLimitError'
  }
}

export class NotUploadingError extends Error {
  constructor() {
    super('Photo slots can only be reserved while the request is uploading')
    this.name = 'NotUploadingError'
  }
}

const rekey = (o: object, key: (k: string) => string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [key(k), v]))
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
const toQuote = (row: object) => rekey(row, camel) as QuoteRow
const toPhoto = (row: object) => rekey(row, camel) as PhotoRecord

export async function createQuote(
  db: SupabaseClient,
  q: { locale: Locale; kind: QuoteKind; tokenHash: string; ipHash: string },
): Promise<{ id: string }> {
  const { data } = await db
    .from('quote_requests')
    .insert({ locale: q.locale, kind: q.kind, submit_token_hash: q.tokenHash, ip_hash: q.ipHash })
    .select('id')
    .single()
    .throwOnError()
  return { id: data.id }
}

/**
 * The next `count` photo numbers for the request. Reserves none and throws SlotLimitError
 * past 30, or NotUploadingError once the request has left `uploading`.
 */
export async function reservePhotoSlots(db: SupabaseClient, id: string, count: number): Promise<number[]> {
  const { data, error } = await db.rpc('reserve_photo_slots', { p_id: id, p_count: count })
  if (error?.code === SLOT_LIMIT) throw new SlotLimitError()
  if (error?.code === NOT_UPLOADING) throw new NotUploadingError()
  if (error) throw error
  return data
}

/** The request, or null when there is none with this id (including ids that are not uuids). */
export async function getQuote(db: SupabaseClient, id: string): Promise<QuoteRow | null> {
  const { data, error } = await db.from('quote_requests').select('*').eq('id', id).maybeSingle()
  if (error?.code === INVALID_TEXT) return null
  if (error) throw error
  return data ? toQuote(data) : null
}

/**
 * Saves the form and photos and sets status `new` with `submittedAt = now`, all at once.
 * Columns left out keep their values. False, changing nothing, if the request was not `uploading`.
 */
export async function submitQuote(
  db: SupabaseClient,
  id: string,
  columns: SubmitColumns,
  photos: PhotoRecord[],
  now: Date,
): Promise<boolean> {
  const { data } = await db
    .rpc('submit_quote', {
      p_id: id,
      p_columns: rekey(columns, snake),
      p_photos: photos.map((p) => rekey(p, snake)),
      p_now: now.toISOString(),
    })
    .throwOnError()
  return data === true
}

/**
 * Counts one send attempt on a `new` request and returns it with its photos (by number).
 * Null when it is not `new`, has used all MAX_NOTIFY_ATTEMPTS attempts, or another run
 * claimed the same attempt first.
 */
export async function claimForNotify(
  db: SupabaseClient,
  id: string,
): Promise<(QuoteRow & { photos: PhotoRecord[] }) | null> {
  const { data: current } = await db
    .from('quote_requests')
    .select(`notify_attempts, quote_photos(${PHOTO_COLUMNS})`)
    .eq('id', id)
    .eq('status', 'new')
    .lt('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .maybeSingle()
    .throwOnError()
  if (!current) return null
  // Compare-and-set on the attempt count, so two runs can't both take the same attempt.
  const { data: claimed } = await db
    .from('quote_requests')
    .update({ notify_attempts: current.notify_attempts + 1 })
    .eq('id', id)
    .eq('status', 'new')
    .lt('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .eq('notify_attempts', current.notify_attempts)
    .select('*')
    .maybeSingle()
    .throwOnError()
  if (!claimed) return null
  const photos = (current.quote_photos as object[]).map(toPhoto).sort((a, b) => a.n - b.n)
  return { ...toQuote(claimed), photos }
}

/** Sets `notified` on a `new` request. A request in any other status keeps it. */
export async function markNotified(db: SupabaseClient, id: string, now: Date): Promise<void> {
  await db
    .from('quote_requests')
    .update({ status: 'notified', notified_at: now.toISOString() })
    .eq('id', id)
    .eq('status', 'new')
    .throwOnError()
}

/**
 * Records a failed send on a `new` request. It becomes `failed` once it has used
 * MAX_NOTIFY_ATTEMPTS attempts. Returns the status stored afterwards: a request that is
 * not `new` is left alone and its own status comes back.
 */
export async function recordNotifyFailure(db: SupabaseClient, id: string, error: string): Promise<QuoteStatus> {
  // Each update matches only a `new` row, and the status returned is the one it wrote.
  const { data: failed } = await db
    .from('quote_requests')
    .update({ status: 'failed', last_error: error })
    .eq('id', id)
    .eq('status', 'new')
    .gte('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .select('status')
    .maybeSingle()
    .throwOnError()
  if (failed) return failed.status
  const { data: kept } = await db
    .from('quote_requests')
    .update({ last_error: error })
    .eq('id', id)
    .eq('status', 'new')
    .lt('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .select('status')
    .maybeSingle()
    .throwOnError()
  if (kept) return kept.status
  // Neither update matched: the row is not `new`, or it changed between the two updates.
  const { data: row } = await db.from('quote_requests').select('status').eq('id', id).single().throwOnError()
  return row.status
}

/**
 * Sets `failed` on `new` requests that used every attempt without recording a result
 * (the sender died after its claim). Returns their ids for the failure report.
 */
export async function failExhausted(db: SupabaseClient): Promise<string[]> {
  const { data } = await db
    .from('quote_requests')
    .update({ status: 'failed' })
    .eq('status', 'new')
    .gte('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .select('id')
    .throwOnError()
  return data.map((r) => r.id)
}

/** Ids of `new` requests submitted before the cutoff, oldest first. */
export async function listDueForNotify(db: SupabaseClient, submittedBefore: Date): Promise<string[]> {
  const { data } = await db
    .from('quote_requests')
    .select('id')
    .eq('status', 'new')
    .lt('submitted_at', submittedBefore.toISOString())
    .order('submitted_at')
    .throwOnError()
  return data.map((r) => r.id)
}

/** Ids of `uploading` requests older than 24 hours and of any request older than 12 months. */
export async function listQuotesToDelete(db: SupabaseClient, now: Date): Promise<string[]> {
  const staleUpload = new Date(now.getTime() - 24 * HOUR)
  const yearAgo = new Date(now)
  yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1)
  const { data } = await db
    .from('quote_requests')
    .select('id')
    .or(
      `and(status.eq.uploading,created_at.lt."${staleUpload.toISOString()}"),created_at.lt."${yearAgo.toISOString()}"`,
    )
    .throwOnError()
  return data.map((r) => r.id)
}

/** Deletes these requests; their photo rows go with them. Storage files are separate (deleteQuoteFolder). */
export async function deleteQuotes(db: SupabaseClient, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.from('quote_requests').delete().in('id', ids).throwOnError()
}

/** Deletes rate-limit windows that started more than an hour before `now`. */
export async function deleteOldRateLimits(db: SupabaseClient, now: Date): Promise<void> {
  await db
    .from('rate_limits')
    .delete()
    .lt('window_start', new Date(now.getTime() - HOUR).toISOString())
    .throwOnError()
}

/** Counts a request start for the IP hash; false once it is over 5 in the current UTC hour. */
export async function hitRateLimit(db: SupabaseClient, ipHash: string, now: Date): Promise<boolean> {
  const { data } = await db
    .rpc('rate_limit_hit', { p_ip_hash: ipHash, p_now: now.toISOString(), p_max: STARTS_PER_HOUR })
    .throwOnError()
  return data === true
}
