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
  /** When the owner's email was accepted by the sender; a retry never sends it again. */
  ownerNotifiedAt: string | null
  /** When the customer's email was accepted by the sender; a retry never sends it again. */
  customerNotifiedAt: string | null
  /** When the latest send attempt was claimed. */
  lastAttemptAt: string | null
  /** When the heartbeat monitor accepted a failure report naming this `failed` request. */
  failureReportedAt: string | null
  /** Sample data for the demo login; never shown to the owner or emailed about. */
  isDemo: boolean
  /** The company account that asked for this pickup, or that this application became. */
  companyId: string | null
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

/**
 * Which rows a bulk call may touch. The crons pass `live`: every row, except that notify calls skip
 * rows made by tests. Tests share the production database, so they pass their run's marker and
 * touch only rows whose ip_hash starts with it.
 */
export type RowScope = { kind: 'live' } | { kind: 'test'; marker: string }

/** Also written into record_notify_failure (migration 20261221020000_notify_state). */
export const MAX_NOTIFY_ATTEMPTS = 5
/** A claimed request is left to its sender this long before another claim may take it. */
export const NOTIFY_LEASE_MS = 4 * 60 * 1000
const STARTS_PER_HOUR = 5
const HOUR = 3_600_000
/** Uploads can land until start + 4 h (the last URLs are signed at 2 h and live 2 h); 5 h leaves a margin. */
const STALE_UPLOAD_MS = 5 * HOUR
/** A request no send was ever tried for is emailed only this long after it was submitted. */
const UNTRIED_LIMIT_MS = 24 * HOUR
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
  q: { locale: Locale; kind: QuoteKind; tokenHash: string; ipHash: string; companyId?: string; isDemo?: boolean },
): Promise<{ id: string }> {
  const { data } = await db
    .from('quote_requests')
    .insert({
      locale: q.locale,
      kind: q.kind,
      submit_token_hash: q.tokenHash,
      ip_hash: q.ipHash,
      company_id: q.companyId ?? null,
      is_demo: q.isDemo ?? false,
    })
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

/** A test run's marker (`marker` in tests/helpers/db.ts). It holds no `%` or `_`, so it is never a wildcard. */
const TEST_MARKER = /^test-\d+-[0-9a-f]{8}$/
/** PostgREST filter: not a test row. Real ip hashes are 64 hex characters; a null one is kept. */
const NOT_TEST_ROW = 'ip_hash.is.null,ip_hash.not.like.test-*'

type ScopeFilters<Q> = { like(column: 'ip_hash', pattern: string): Q; or(filters: string): Q }

/**
 * Narrows the query to the scope: a test scope to its marker's rows (throwing, before any query
 * runs, on anything that is not a test marker); a live scope to every row, or to every row but
 * test rows when `skipTestRows`.
 */
function inScope<Q extends ScopeFilters<Q>>(q: Q, scope: RowScope, skipTestRows: boolean): Q {
  if (scope.kind === 'test') {
    if (!TEST_MARKER.test(scope.marker)) throw new Error('row scope: not a test marker')
    return q.like('ip_hash', `${scope.marker}%`)
  }
  return skipTestRows ? q.or(NOT_TEST_ROW) : q
}

/** PostgREST filter: no attempt was claimed, or the latest claim's lease has run out by `now`. */
const leaseOver = (now: Date) =>
  `last_attempt_at.is.null,last_attempt_at.lt."${new Date(now.getTime() - NOTIFY_LEASE_MS).toISOString()}"`

/**
 * Counts one send attempt on a `new` request, stamps `lastAttemptAt = now`, and returns the
 * request with its photos (by number). Null when it is not `new`, has used all
 * MAX_NOTIFY_ATTEMPTS attempts, is inside another claim's lease, or another run claimed the
 * same attempt first.
 */
export async function claimForNotify(
  db: SupabaseClient,
  id: string,
  now: Date,
): Promise<(QuoteRow & { photos: PhotoRecord[] }) | null> {
  const { data: current } = await db
    .from('quote_requests')
    .select(`notify_attempts, quote_photos(${PHOTO_COLUMNS})`)
    .eq('id', id)
    .eq('status', 'new')
    .lt('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .or(leaseOver(now))
    .maybeSingle()
    .throwOnError()
  if (!current) return null
  // Compare-and-set on the attempt count, so two runs can't both take the same attempt.
  const { data: claimed } = await db
    .from('quote_requests')
    .update({ notify_attempts: current.notify_attempts + 1, last_attempt_at: now.toISOString() })
    .eq('id', id)
    .eq('status', 'new')
    .lt('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .eq('notify_attempts', current.notify_attempts)
    .or(leaseOver(now))
    .select('*')
    .maybeSingle()
    .throwOnError()
  if (!claimed) return null
  const photos = (current.quote_photos as object[]).map(toPhoto).sort((a, b) => a.n - b.n)
  return { ...toQuote(claimed), photos }
}

/** Records that one email of a `new` request was sent. False, changing nothing, if the request is not `new`. */
export async function markEmailSent(
  db: SupabaseClient,
  id: string,
  which: 'owner' | 'customer',
  now: Date,
): Promise<boolean> {
  const { data } = await db
    .from('quote_requests')
    .update({ [`${which}_notified_at`]: now.toISOString() })
    .eq('id', id)
    .eq('status', 'new')
    .select('id')
    .maybeSingle()
    .throwOnError()
  return data !== null
}

/** Sets `notified` on a `new` request. False, changing nothing, if the request is not `new`. */
export async function markNotified(db: SupabaseClient, id: string, now: Date): Promise<boolean> {
  const { data } = await db
    .from('quote_requests')
    .update({ status: 'notified', notified_at: now.toISOString() })
    .eq('id', id)
    .eq('status', 'new')
    .select('id')
    .maybeSingle()
    .throwOnError()
  return data !== null
}

/**
 * Records a failed send on a `new` request, in one update: it becomes `failed` once it has used
 * MAX_NOTIFY_ATTEMPTS attempts. Returns the status stored, or null when no `new` request has this id.
 */
export async function recordNotifyFailure(
  db: SupabaseClient,
  id: string,
  error: string,
): Promise<'new' | 'failed' | null> {
  const { data } = await db.rpc('record_notify_failure', { p_id: id, p_error: error }).throwOnError()
  return data
}

/**
 * Sets `failed` on `new` requests, submitted by `now`, that used every attempt without recording
 * a result (the sender died after its claim) and whose latest claim's lease has run out, so a
 * last attempt still sending is never failed. Returns their ids for the failure report.
 * The live scope skips test rows.
 */
export async function failExhausted(db: SupabaseClient, now: Date, scope: RowScope): Promise<string[]> {
  // PostgREST ANDs the lease `or` with the live scope's `or`, as it does every filter.
  const { data } = await inScope(
    db
      .from('quote_requests')
      .update({ status: 'failed' })
      .eq('status', 'new')
      .gte('notify_attempts', MAX_NOTIFY_ATTEMPTS)
      .lte('submitted_at', now.toISOString())
      .or(leaseOver(now)),
    scope,
    true,
  )
    .select('id')
    .throwOnError()
  return data.map((r) => r.id)
}

/**
 * Ids of at most `limit` `new` requests submitted before the cutoff and by `now`, oldest first,
 * so a request submitted in the future is never listed. One never tried within a day of being
 * submitted arrived while email was off, and is left alone, so turning email on doesn't send
 * customers old confirmations. The live scope skips test rows.
 */
export async function listDueForNotify(
  db: SupabaseClient,
  submittedBefore: Date,
  now: Date,
  scope: RowScope,
  limit: number,
): Promise<string[]> {
  const { data } = await inScope(
    db
      .from('quote_requests')
      .select('id')
      .eq('status', 'new')
      .lt('submitted_at', submittedBefore.toISOString())
      .lte('submitted_at', now.toISOString())
      .or(`notify_attempts.gt.0,submitted_at.gte."${new Date(now.getTime() - UNTRIED_LIMIT_MS).toISOString()}"`),
    scope,
    true,
  )
    .order('submitted_at')
    .limit(limit)
    .throwOnError()
  return data.map((r) => r.id)
}

/**
 * Ids of at most `limit` `failed` requests not yet reported to the heartbeat monitor, oldest
 * first. The live scope skips test rows.
 */
export async function listUnreportedFailures(db: SupabaseClient, scope: RowScope, limit = 50): Promise<string[]> {
  const { data } = await inScope(
    db.from('quote_requests').select('id').eq('status', 'failed').is('failure_reported_at', null),
    scope,
    true,
  )
    .order('submitted_at')
    .limit(limit)
    .throwOnError()
  return data.map((r) => r.id)
}

/** Records that the monitor accepted a report naming these requests, on those not already recorded. */
export async function markFailuresReported(db: SupabaseClient, ids: string[], now: Date): Promise<void> {
  if (ids.length === 0) return
  await db
    .from('quote_requests')
    .update({ failure_reported_at: now.toISOString() })
    .in('id', ids)
    .is('failure_reported_at', null)
    .throwOnError()
}

/**
 * Ids of `uploading` requests older than 5 hours and of any request older than 12 months. The
 * live scope covers every row, so it also clears test rows a killed run left behind.
 */
export async function listQuotesToDelete(db: SupabaseClient, now: Date, scope: RowScope): Promise<string[]> {
  const staleUpload = new Date(now.getTime() - STALE_UPLOAD_MS)
  const yearAgo = new Date(now)
  yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1)
  const { data } = await inScope(
    db
      .from('quote_requests')
      .select('id')
      .or(
        `and(status.eq.uploading,created_at.lt."${staleUpload.toISOString()}"),created_at.lt."${yearAgo.toISOString()}"`,
      ),
    scope,
    false,
  ).throwOnError()
  return data.map((r) => r.id)
}

/** Deletes these requests; their photo rows go with them. Storage files are separate (deleteQuoteFolder). */
export async function deleteQuotes(db: SupabaseClient, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.from('quote_requests').delete().in('id', ids).throwOnError()
}

/** Deletes rate-limit windows that started more than an hour before `now`. The live scope covers every row. */
export async function deleteOldRateLimits(db: SupabaseClient, now: Date, scope: RowScope): Promise<void> {
  await inScope(
    db
      .from('rate_limits')
      .delete()
      .lt('window_start', new Date(now.getTime() - HOUR).toISOString()),
    scope,
    false,
  ).throwOnError()
}

/** Counts one hit for the IP hash; false once it is over `max` (5, for request starts) in the current UTC hour. */
export async function hitRateLimit(db: SupabaseClient, ipHash: string, now: Date, max = STARTS_PER_HOUR): Promise<boolean> {
  const { data } = await db
    .rpc('rate_limit_hit', { p_ip_hash: ipHash, p_now: now.toISOString(), p_max: max })
    .throwOnError()
  return data === true
}
