import {
  BUCKET,
  createUploadTargets,
  deleteQuoteFolder,
  listUploaded,
  photoPath,
  removePaths,
  signedUrl,
  thumbPath,
} from '@/lib/server/photo-storage'
import {
  MAX_NOTIFY_ATTEMPTS,
  NOTIFY_LEASE_MS,
  NotUploadingError,
  SlotLimitError,
  claimForNotify,
  deleteOldRateLimits,
  deleteQuotes,
  failExhausted,
  getQuote,
  hitRateLimit,
  listDueForNotify,
  listQuotesToDelete,
  markEmailSent,
  markNotified,
  recordNotifyFailure,
  reservePhotoSlots,
  submitQuote,
  type PhotoRecord,
  type SubmitColumns,
} from '@/lib/server/quotes-repo'
import { anon, db, marker, newQuote } from '../helpers/db'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// Submitted far in the future, so a row left behind by an interrupted run is never due
// for the notify cron and can't email the owner. Tests that need due rows backdate them.
const later = new Date('2999-01-01T00:00:00Z')

const columns: SubmitColumns = {
  kind: 'business',
  name: 'Test Lan',
  phone: '+15555550100',
  email: null,
  contactPref: 'text',
  zip: '02134',
  preferredDate: '2026-12-25',
  description: 'Old couch',
}

const photo = (id: string, n: number): PhotoRecord => ({
  n,
  path: photoPath(id, n, 'jpg'),
  thumbPath: thumbPath(id, n),
  width: 2000,
  height: 1500,
  bytes: 123_456,
})

const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
)

/** Test setup only: moves one of this run's rows back in time. */
const backdate = (id: string, createdAt: Date) =>
  db.from('quote_requests').update({ created_at: createdAt.toISOString() }).eq('id', id).throwOnError()

/**
 * Test setup only: a `new` row of this run that has used `attempts` send attempts, the latest
 * claimed at `lastAttemptAt` (none by default). Submitted in 2999 unless told otherwise.
 */
async function submittedWithAttempts(
  attempts: number,
  o: { submittedAt?: Date; lastAttemptAt?: Date } = {},
): Promise<string> {
  const id = await newQuote()
  await submitQuote(db, id, columns, [], o.submittedAt ?? later)
  await db
    .from('quote_requests')
    .update({ notify_attempts: attempts, last_attempt_at: o.lastAttemptAt?.toISOString() ?? null })
    .eq('id', id)
    .throwOnError()
  return id
}

/** `now` moved forward by `ms`. */
const plus = (now: Date, ms: number) => new Date(now.getTime() + ms)

test('rate limit allows 5 per hour then blocks', async () => {
  const ip = `${marker}:ip1`
  const now = new Date('2026-12-21T10:05:00Z')
  for (let i = 0; i < 5; i++) expect(await hitRateLimit(db, ip, now)).toBe(true)
  expect(await hitRateLimit(db, ip, now)).toBe(false)
  expect(await hitRateLimit(db, ip, new Date('2026-12-21T11:00:00Z'))).toBe(true)
  expect(await hitRateLimit(db, `${marker}:ip2`, now)).toBe(true)
})

test('photo slots are sequential and capped at 30', async () => {
  const id = await newQuote()
  expect(await reservePhotoSlots(db, id, 3)).toEqual([0, 1, 2])
  expect(await reservePhotoSlots(db, id, 2)).toEqual([3, 4])
  await expect(reservePhotoSlots(db, id, 26)).rejects.toBeInstanceOf(SlotLimitError)
  // the refused reservation changed nothing
  expect(await reservePhotoSlots(db, id, 25)).toEqual(Array.from({ length: 25 }, (_, i) => i + 5))
  await expect(reservePhotoSlots(db, id, 1)).rejects.toBeInstanceOf(SlotLimitError)
  expect((await getQuote(db, id))!.photoSlots).toBe(30)
})

test('photo slots are only reserved while the request is uploading', async () => {
  const id = await newQuote()
  expect(await reservePhotoSlots(db, id, 1)).toEqual([0])
  await submitQuote(db, id, columns, [], later)
  await expect(reservePhotoSlots(db, id, 1)).rejects.toBeInstanceOf(NotUploadingError)
  expect((await getQuote(db, id))!.photoSlots).toBe(1)
  // an unknown id is neither error
  const unknown = reservePhotoSlots(db, crypto.randomUUID(), 1)
  await expect(unknown).rejects.not.toBeInstanceOf(NotUploadingError)
  await expect(unknown).rejects.not.toBeInstanceOf(SlotLimitError)
})

test('submitQuote only succeeds once', async () => {
  const id = await newQuote()
  expect(await submitQuote(db, id, columns, [photo(id, 0)], later)).toBe(true)
  expect(await submitQuote(db, id, { ...columns, name: 'Someone else' }, [photo(id, 1)], later)).toBe(false)
  const row = (await getQuote(db, id))!
  expect(row).toMatchObject({ ...columns, status: 'new', locale: 'en', notifyAttempts: 0, ipHash: `${marker}:quote` })
  expect(new Date(row.submittedAt!).toISOString()).toBe(later.toISOString())
})

test('submitQuote sets only the columns it is given', async () => {
  const id = await newQuote({ kind: 'business_account', locale: 'vi' })
  const business: SubmitColumns = {
    name: 'Test Minh',
    phone: '+15555550101',
    email: 'minh@example.com',
    company: 'Test Co',
    siteCount: 3,
    sites: 'Main St',
    frequency: 'weekly',
    notes: 'Back gate',
    description: 'Pallets',
  }
  expect(await submitQuote(db, id, business, [], later)).toBe(true)
  expect(await getQuote(db, id)).toMatchObject({ ...business, kind: 'business_account', locale: 'vi', zip: null })
})

test('claimForNotify returns the row with its photos, markNotified ends it', async () => {
  const id = await newQuote()
  await submitQuote(db, id, columns, [photo(id, 1), { ...photo(id, 0), thumbPath: null, width: null, height: null }], later)
  const now = new Date()
  const claimed = (await claimForNotify(db, id, now))!
  expect(claimed).toMatchObject({
    id,
    status: 'new',
    notifyAttempts: 1,
    name: 'Test Lan',
    ownerNotifiedAt: null,
    customerNotifiedAt: null,
  })
  expect(new Date(claimed.lastAttemptAt!).toISOString()).toBe(now.toISOString())
  expect(claimed.photos).toEqual([{ ...photo(id, 0), thumbPath: null, width: null, height: null }, photo(id, 1)])
  expect(await markNotified(db, id, later)).toBe(true)
  const row = (await getQuote(db, id))!
  expect(row.status).toBe('notified')
  expect(new Date(row.notifiedAt!).toISOString()).toBe(later.toISOString())
  expect(await claimForNotify(db, id, plus(now, HOUR))).toBeNull()
})

test('claimForNotify skips rows that are not new, getQuote returns null for unknown ids', async () => {
  const id = await newQuote()
  expect(await claimForNotify(db, id, new Date())).toBeNull()
  expect((await getQuote(db, id))!.notifyAttempts).toBe(0)
  expect(await getQuote(db, '00000000-0000-4000-8000-000000000000')).toBeNull()
  expect(await getQuote(db, 'not-a-uuid')).toBeNull()
})

test('a claim inside the lease returns null', async () => {
  const id = await submittedWithAttempts(0)
  const t0 = new Date()
  expect(await claimForNotify(db, id, t0)).toMatchObject({ notifyAttempts: 1 })
  expect(await claimForNotify(db, id, t0)).toBeNull()
  expect(await claimForNotify(db, id, plus(t0, NOTIFY_LEASE_MS - 1000))).toBeNull()
  expect(await getQuote(db, id)).toMatchObject({ status: 'new', notifyAttempts: 1 })
  const next = plus(t0, NOTIFY_LEASE_MS + 1000)
  const claimed = (await claimForNotify(db, id, next))!
  expect(claimed.notifyAttempts).toBe(2)
  expect(new Date(claimed.lastAttemptAt!).toISOString()).toBe(next.toISOString())
})

test('recordNotifyFailure fails the row on the 5th attempt', async () => {
  const id = await newQuote()
  await submitQuote(db, id, columns, [], later)
  const t0 = new Date()
  const statuses: (string | null)[] = []
  for (let i = 1; i <= 5; i++) {
    // each attempt is claimed after the previous one's lease ran out
    expect(await claimForNotify(db, id, plus(t0, i * 5 * MINUTE))).toMatchObject({ notifyAttempts: i })
    statuses.push(await recordNotifyFailure(db, id, `send failed ${i}`))
  }
  expect(statuses).toEqual(['new', 'new', 'new', 'new', 'failed'])
  expect(await getQuote(db, id)).toMatchObject({ status: 'failed', notifyAttempts: 5, lastError: 'send failed 5' })
  expect(await claimForNotify(db, id, plus(t0, HOUR))).toBeNull()
})

test('markNotified only changes new rows and says whether it did', async () => {
  const open = await newQuote()
  expect(await markNotified(db, open, later)).toBe(false)
  expect(await getQuote(db, open)).toMatchObject({ status: 'uploading', notifiedAt: null })

  const failed = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS)
  await db.from('quote_requests').update({ status: 'failed' }).eq('id', failed).throwOnError()
  expect(await markNotified(db, failed, later)).toBe(false)
  expect(await getQuote(db, failed)).toMatchObject({ status: 'failed', notifiedAt: null })
})

test('markEmailSent records each email on a new row only', async () => {
  const id = await submittedWithAttempts(1)
  const t = new Date('2026-12-21T12:00:00Z')
  expect(await markEmailSent(db, id, 'owner', t)).toBe(true)
  expect(await getQuote(db, id)).toMatchObject({ customerNotifiedAt: null, status: 'new' })
  expect(new Date((await getQuote(db, id))!.ownerNotifiedAt!).toISOString()).toBe(t.toISOString())
  expect(await markEmailSent(db, id, 'customer', t)).toBe(true)
  expect(new Date((await getQuote(db, id))!.customerNotifiedAt!).toISOString()).toBe(t.toISOString())

  const open = await newQuote()
  expect(await markEmailSent(db, open, 'owner', t)).toBe(false)
  expect(await getQuote(db, open)).toMatchObject({ ownerNotifiedAt: null })
})

test('recordNotifyFailure returns null and changes nothing for a row that is not new', async () => {
  const done = await newQuote()
  await submitQuote(db, done, columns, [], later)
  await markNotified(db, done, later)
  expect(await recordNotifyFailure(db, done, 'late failure')).toBeNull()
  expect(await getQuote(db, done)).toMatchObject({ status: 'notified', lastError: null })

  const open = await newQuote()
  expect(await recordNotifyFailure(db, open, 'early failure')).toBeNull()
  expect(await getQuote(db, open)).toMatchObject({ status: 'uploading', lastError: null })

  expect(await recordNotifyFailure(db, crypto.randomUUID(), 'no such row')).toBeNull()

  // a row that used every attempt without a recorded result is failed by the next failure
  const exhausted = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS)
  expect(await recordNotifyFailure(db, exhausted, 'last failure')).toBe('failed')
  expect(await getQuote(db, exhausted)).toMatchObject({ status: 'failed', lastError: 'last failure' })
})

test('claimForNotify never takes a sixth attempt', async () => {
  const now = new Date()
  const exhausted = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS)
  expect(await claimForNotify(db, exhausted, now)).toBeNull()
  expect(await getQuote(db, exhausted)).toMatchObject({ status: 'new', notifyAttempts: 5 })

  const lastTry = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS - 1)
  expect(await claimForNotify(db, lastTry, now)).toMatchObject({ notifyAttempts: 5 })
  expect(await claimForNotify(db, lastTry, plus(now, HOUR))).toBeNull()
})

test('failExhausted fails submitted new rows that used every attempt outside the lease, and only those', async () => {
  // The production cron passes the real time, so these rows (submitted in 2999) are invisible
  // to it. This test passes a time in 2999 instead.
  const now = new Date('2999-06-01T00:00:00Z')
  const exhausted = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS)
  const leaseOver = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS, { lastAttemptAt: plus(now, -NOTIFY_LEASE_MS - MINUTE) })
  const sending = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS, { lastAttemptAt: plus(now, -MINUTE) })
  const future = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS, { submittedAt: new Date('2999-12-01T00:00:00Z') })
  const lastTry = await submittedWithAttempts(MAX_NOTIFY_ATTEMPTS - 1)
  const open = await newQuote()
  await db.from('quote_requests').update({ notify_attempts: MAX_NOTIFY_ATTEMPTS }).eq('id', open).throwOnError()

  // failExhausted acts on every such row. Stop here if a row not made by tests is in that
  // state, so a test never takes over the cron's failure report for a real request.
  const { count } = await db
    .from('quote_requests')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'new')
    .gte('notify_attempts', MAX_NOTIFY_ATTEMPTS)
    .or('ip_hash.is.null,ip_hash.not.like.test-*')
    .throwOnError()
  expect(count).toBe(0)

  const ids = await failExhausted(db, now)
  expect(ids).toEqual(expect.arrayContaining([exhausted, leaseOver]))
  for (const id of [sending, future, lastTry, open]) expect(ids).not.toContain(id)
  for (const id of [exhausted, leaseOver]) expect(await getQuote(db, id)).toMatchObject({ status: 'failed', notifyAttempts: 5 })
  for (const id of [sending, future]) expect(await getQuote(db, id)).toMatchObject({ status: 'new', notifyAttempts: 5 })
  expect(await getQuote(db, lastTry)).toMatchObject({ status: 'new', notifyAttempts: 4 })
  expect(await getQuote(db, open)).toMatchObject({ status: 'uploading', notifyAttempts: 5 })
  expect(await failExhausted(db, now)).not.toContain(exhausted)
})

test('listDueForNotify returns new rows submitted before the cutoff', async () => {
  // Backdated so the cutoff below can only reach rows made by tests.
  const t0 = new Date('2000-01-01T00:00:00Z')
  const due = await newQuote()
  await submitQuote(db, due, columns, [], t0)
  const recent = await newQuote()
  await submitQuote(db, recent, columns, [], new Date(t0.getTime() + 5 * MINUTE))
  const done = await newQuote()
  await submitQuote(db, done, columns, [], t0)
  await markNotified(db, done, t0)
  const open = await newQuote()
  const future = await newQuote()
  await submitQuote(db, future, columns, [], later)

  const ids = await listDueForNotify(db, new Date(t0.getTime() + 2 * MINUTE))
  expect(ids).toContain(due)
  for (const id of [recent, done, open, future]) expect(ids).not.toContain(id)
})

test('listQuotesToDelete finds stale uploads and year-old requests; deleteQuotes deletes only the ids given', async () => {
  // Backdated well before any real row, so the result can only include rows made by tests.
  const now = new Date('2001-06-01T00:00:00Z')
  const ago = (ms: number) => new Date(now.getTime() - ms)
  const staleUpload = await newQuote()
  await backdate(staleUpload, ago(25 * HOUR))
  const freshUpload = await newQuote()
  await backdate(freshUpload, ago(23 * HOUR))
  const yearOld = await newQuote()
  const monthsOld = await newQuote()
  for (const [id, age] of [[yearOld, 400 * DAY], [monthsOld, 330 * DAY]] as const) {
    await submitQuote(db, id, columns, [], later)
    await markNotified(db, id, later)
    await backdate(id, ago(age))
  }

  const ids = await listQuotesToDelete(db, now)
  expect(ids).toEqual(expect.arrayContaining([staleUpload, yearOld]))
  for (const id of [freshUpload, monthsOld]) expect(ids).not.toContain(id)

  await deleteQuotes(db, [staleUpload, yearOld])
  expect(await getQuote(db, staleUpload)).toBeNull()
  expect(await getQuote(db, yearOld)).toBeNull()
  expect(await getQuote(db, freshUpload)).not.toBeNull()
  expect(await getQuote(db, monthsOld)).not.toBeNull()
})

test('deleteOldRateLimits removes windows older than an hour', async () => {
  // Year 2000 windows: the cutoff below can only reach rows made by tests.
  await hitRateLimit(db, `${marker}:old`, new Date('2000-01-01T09:30:00Z'))
  await hitRateLimit(db, `${marker}:current`, new Date('2000-01-01T12:10:00Z'))
  await deleteOldRateLimits(db, new Date('2000-01-01T12:30:00Z'))
  const { data } = await db.from('rate_limits').select('ip_hash').like('ip_hash', `${marker}:%`).throwOnError()
  expect(data.map((r: { ip_hash: string }) => r.ip_hash)).toEqual([`${marker}:current`])
})

test('signed upload target accepts an upload and listUploaded sees it', async () => {
  const id = await newQuote()
  const [target, original] = await createUploadTargets(db, id, [
    { n: 0, ext: 'jpg', thumb: true },
    { n: 1, ext: 'heic', thumb: false },
  ])
  expect(target).toMatchObject({ n: 0, path: `quotes/${id}/0.jpg`, thumbPath: `quotes/${id}/0-thumb.jpg` })
  expect(original).toMatchObject({ n: 1, path: `quotes/${id}/1.heic`, thumbPath: null, thumbToken: null })

  const bucket = anon.storage.from(BUCKET)
  const opts = { contentType: 'image/jpeg' }
  expect((await bucket.uploadToSignedUrl(target.path, target.token, JPEG, opts)).error).toBeNull()
  expect((await bucket.uploadToSignedUrl(target.thumbPath!, target.thumbToken!, JPEG, opts)).error).toBeNull()
  // a retry of an upload that already landed still succeeds
  expect((await bucket.uploadToSignedUrl(target.path, target.token, JPEG, opts)).error).toBeNull()
  expect(await listUploaded(db, id)).toEqual(new Set(['0.jpg', '0-thumb.jpg']))

  const res = await fetch(await signedUrl(db, target.path, 60))
  expect(res.status).toBe(200)
  expect(Buffer.from(await res.arrayBuffer()).equals(JPEG)).toBe(true)

  await removePaths(db, [target.thumbPath!])
  expect(await listUploaded(db, id)).toEqual(new Set(['0.jpg']))
  await deleteQuoteFolder(db, id)
  expect(await listUploaded(db, id)).toEqual(new Set())
})

test('the bucket takes only the listed photo types', async () => {
  const types = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif']
  const { data: bucket } = await db.storage.getBucket(BUCKET)
  expect(bucket).toMatchObject({ public: false, file_size_limit: 15728640, allowed_mime_types: types })

  const id = await newQuote()
  const [target] = await createUploadTargets(db, id, [{ n: 0, ext: 'jpg', thumb: false }])
  const upload = (body: Buffer, contentType: string) =>
    anon.storage.from(BUCKET).uploadToSignedUrl(target.path, target.token, body, { contentType })
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  expect((await upload(svg, 'image/svg+xml')).error).not.toBeNull()
  expect(await listUploaded(db, id)).toEqual(new Set())
  for (const type of types) expect((await upload(JPEG, type)).error, type).toBeNull()
  expect(await listUploaded(db, id)).toEqual(new Set(['0.jpg']))
})

test('anon key cannot read quote_requests or the bucket', async () => {
  const id = await newQuote()
  await submitQuote(db, id, columns, [photo(id, 0)], later)
  await hitRateLimit(db, `${marker}:anon`, later)
  const [target] = await createUploadTargets(db, id, [{ n: 0, ext: 'jpg', thumb: false }])
  expect((await anon.storage.from(BUCKET).uploadToSignedUrl(target.path, target.token, JPEG, { contentType: 'image/jpeg' })).error).toBeNull()

  // tables: no rows come back (an error, or an empty list)
  for (const table of ['quote_requests', 'quote_photos', 'rate_limits']) {
    const { data } = await anon.from(table).select('*').limit(1)
    expect(data ?? []).toEqual([])
  }

  // the security-definer functions are not callable with the publishable key
  const other = await newQuote()
  const calls = [
    anon.rpc('rate_limit_hit', { p_ip_hash: `${marker}:anon-rpc`, p_now: later.toISOString(), p_max: 5 }),
    anon.rpc('reserve_photo_slots', { p_id: other, p_count: 1 }),
    anon.rpc('submit_quote', { p_id: other, p_columns: {}, p_photos: [], p_now: later.toISOString() }),
    anon.rpc('record_notify_failure', { p_id: other, p_error: 'anon' }),
  ]
  for (const { error } of await Promise.all(calls)) expect(error).not.toBeNull()
  expect(await getQuote(db, other)).toMatchObject({ status: 'uploading', photoSlots: 0 })

  // the bucket: nothing can be read, listed, signed or written directly
  const bucket = anon.storage.from(BUCKET)
  expect((await bucket.download(target.path)).error).not.toBeNull()
  expect((await bucket.list(`quotes/${id}`)).data ?? []).toEqual([])
  expect((await bucket.createSignedUrl(target.path, 60)).error).not.toBeNull()
  expect((await fetch(bucket.getPublicUrl(target.path).data.publicUrl)).ok).toBe(false)
  expect((await bucket.upload(`quotes/${id}/9.jpg`, JPEG, { contentType: 'image/jpeg' })).error).not.toBeNull()
  expect(await listUploaded(db, id)).toEqual(new Set(['0.jpg']))
})
