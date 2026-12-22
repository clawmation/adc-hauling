import { pingHeartbeat, runCleanup, runNotifyRetries } from '@/lib/server/handlers/cron'
import { notifyQuote } from '@/lib/server/notify'
import { BUCKET, listUploaded, photoPath, thumbPath } from '@/lib/server/photo-storage'
import {
  MAX_NOTIFY_ATTEMPTS,
  getQuote,
  hitRateLimit,
  markNotified,
  submitQuote,
  type SubmitColumns,
} from '@/lib/server/quotes-repo'
import { db, marker, newQuote } from '../helpers/db'
import { testDeps } from '../helpers/deps'
import { createMemorySender } from '../helpers/memory-sender'
import { JPEG, quarantine } from '../helpers/quote-flow'

// Every row here comes from newQuote: it carries this run's marker, the cron runs below use
// testDeps (scope: this run's marker), and the rows are deleted, with their photo folders,
// after each test. Rows a test needs due are backdated and then sent with the memory sender
// in the same test; rows that end `failed` are moved to 2999 right after the check.

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const HB = 'https://hb.example.com/ping/abc'
const later = new Date('2999-01-01T00:00:00Z')

const columns: SubmitColumns = {
  name: 'Test Lan',
  phone: '+15555550100',
  email: 'lan@example.com',
  contactPref: 'text',
  zip: '02134',
  description: 'Old couch',
}

/** A `new` row of this run (or of `ipHash`), submitted at `at`, that has used `attempts` send attempts. */
async function submitted(at: Date, attempts = 0, ipHash?: string): Promise<string> {
  const id = await newQuote(ipHash ? { ipHash } : {})
  expect(await submitQuote(db, id, columns, [], at)).toBe(true)
  if (attempts > 0) await db.from('quote_requests').update({ notify_attempts: attempts }).eq('id', id).throwOnError()
  return id
}

const backdate = (id: string, createdAt: Date) =>
  db.from('quote_requests').update({ created_at: createdAt.toISOString() }).eq('id', id).throwOnError()

/** Uploads photo 0 and its thumbnail into the request's folder. */
async function upload(id: string): Promise<void> {
  const bucket = db.storage.from(BUCKET)
  const results = await Promise.all(
    [photoPath(id, 0, 'jpg'), thumbPath(id, 0)].map((path) => bucket.upload(path, JPEG, { contentType: 'image/jpeg' })),
  )
  for (const { error } of results) expect(error).toBeNull()
}

const heartbeat = () => vi.fn<typeof fetch>(async () => new Response('OK'))

test('retries only rows new for more than 2 minutes', async () => {
  const now = new Date()
  const email = createMemorySender()
  const deps = testDeps({ email, now: () => now })
  const due = await submitted(new Date(now.getTime() - 3 * MINUTE))
  const recent = await submitted(new Date(now.getTime() - MINUTE))

  expect(await runNotifyRetries(deps)).toEqual({ attempted: 1, failed: [] })
  expect(await getQuote(db, due)).toMatchObject({ status: 'notified', notifyAttempts: 1 })
  expect(await getQuote(db, recent)).toMatchObject({ status: 'new', notifyAttempts: 0 })
  expect(email.sent.map((e) => e.idempotencyKey)).toEqual([`quote-owner/${due}/1`, `quote-customer/${due}/1`])

  // sent now, as the next run would, so no row stays `new`
  expect(await notifyQuote(recent, deps)).toBe('notified')
})

test('a cron run in a test scope never touches another run’s rows', async () => {
  const now = new Date()
  const deps = testDeps({ now: () => now })
  const other = await submitted(new Date(now.getTime() - 3 * MINUTE), 0, `test-${now.getTime()}-0000beef:quote`)
  const result = await runNotifyRetries(deps)
  expect(await getQuote(db, other)).toMatchObject({ status: 'new', notifyAttempts: 0 })
  await quarantine(other)
  expect(result).toEqual({ attempted: 0, failed: [] })
})

test('a row failing for the fifth time is reported to the heartbeat /fail', async () => {
  const now = new Date()
  const deps = testDeps({ email: createMemorySender({ failWith: 'Resend is down' }), now: () => now })
  const id = await submitted(new Date(now.getTime() - 3 * MINUTE), MAX_NOTIFY_ATTEMPTS - 1)

  const result = await runNotifyRetries(deps)
  expect(await getQuote(db, id)).toMatchObject({ status: 'failed', notifyAttempts: 5, lastError: 'owner_email: Resend is down' })
  await quarantine(id)
  expect(result).toEqual({ attempted: 1, failed: [id] })

  const fetchFn = heartbeat()
  await pingHeartbeat(HB, result.failed, fetchFn)
  expect(fetchFn).toHaveBeenCalledTimes(1)
  expect(fetchFn).toHaveBeenCalledWith(
    `${HB}/fail`,
    expect.objectContaining({
      method: 'POST',
      body: `Quote requests that could not be emailed: ${id}. Open Supabase, Table editor, quote_requests, status failed.`,
    }),
  )
})

test('the failure report lists only rows that failed during this run', async () => {
  const now = new Date()
  const deps = testDeps({ now: () => now })
  // Its last attempt was claimed 10 minutes ago and never recorded a result (the sender died).
  const died = await submitted(new Date(now.getTime() - 30 * MINUTE), MAX_NOTIFY_ATTEMPTS)
  await db
    .from('quote_requests')
    .update({ last_attempt_at: new Date(now.getTime() - 10 * MINUTE).toISOString() })
    .eq('id', died)
    .throwOnError()
  // Failed in an earlier run.
  const earlier = await submitted(later, MAX_NOTIFY_ATTEMPTS)
  await db.from('quote_requests').update({ status: 'failed' }).eq('id', earlier).throwOnError()

  const first = await runNotifyRetries(deps)
  expect(await getQuote(db, died)).toMatchObject({ status: 'failed', notifyAttempts: 5 })
  await quarantine(died)
  expect(first).toEqual({ attempted: 0, failed: [died] })
  expect(await runNotifyRetries(deps)).toEqual({ attempted: 0, failed: [] })
})

test('heartbeat success ping when nothing failed', async () => {
  const now = new Date()
  const deps = testDeps({ now: () => now })
  const id = await submitted(new Date(now.getTime() - 3 * MINUTE))

  const result = await runNotifyRetries(deps)
  expect(await getQuote(db, id)).toMatchObject({ status: 'notified' })
  expect(result).toEqual({ attempted: 1, failed: [] })

  const fetchFn = heartbeat()
  await pingHeartbeat(HB, result.failed, fetchFn)
  expect(fetchFn).toHaveBeenCalledTimes(1)
  const [url, init] = fetchFn.mock.calls[0]
  expect(url).toBe(HB)
  expect(init?.method ?? 'GET').toBe('GET')
})

test('cleanup deletes stale uploads and year-old requests with their files', async () => {
  const now = new Date()
  const ago = (ms: number) => new Date(now.getTime() - ms)
  const stale = await newQuote()
  await upload(stale)
  await backdate(stale, ago(6 * HOUR))
  const yearOld = await newQuote()
  await upload(yearOld)
  await submitQuote(db, yearOld, columns, [], later)
  await markNotified(db, yearOld, later)
  await backdate(yearOld, ago(366 * DAY))
  const fresh = await newQuote()
  await upload(fresh)
  await backdate(fresh, ago(4 * HOUR))
  await hitRateLimit(db, `${marker}:old`, ago(2 * HOUR))
  await hitRateLimit(db, `${marker}:current`, now)

  expect(await runCleanup(testDeps({ now: () => now }))).toEqual({ deleted: 2 })
  for (const id of [stale, yearOld]) {
    expect(await getQuote(db, id)).toBeNull()
    expect(await listUploaded(db, id)).toEqual(new Set())
  }
  expect(await getQuote(db, fresh)).toMatchObject({ status: 'uploading' })
  expect(await listUploaded(db, fresh)).toEqual(new Set(['0.jpg', '0-thumb.jpg']))
  const { data } = await db.from('rate_limits').select('ip_hash').like('ip_hash', `${marker}:%`).throwOnError()
  expect(data.map((r: { ip_hash: string }) => r.ip_hash)).toEqual([`${marker}:current`])
})
