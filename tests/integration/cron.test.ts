import type { EmailSender } from '@/lib/server/email/types'
import { runCleanup, runNotifyRetries } from '@/lib/server/handlers/cron'
import { notifyQuote } from '@/lib/server/notify'
import { BUCKET, listUploaded, photoPath, thumbPath } from '@/lib/server/photo-storage'
import {
  MAX_NOTIFY_ATTEMPTS,
  failExhausted,
  getQuote,
  hitRateLimit,
  markNotified,
  submitQuote,
  type SubmitColumns,
} from '@/lib/server/quotes-repo'
import { anon, db, marker, newQuote } from '../helpers/db'
import { testDeps } from '../helpers/deps'
import { createMemorySender } from '../helpers/memory-sender'
import { JPEG, quarantine } from '../helpers/quote-flow'

// Every row here comes from newQuote: it carries this run's marker, the cron runs below use
// testDeps (scope: this run's marker), and the rows are deleted, with their photo folders,
// after each test. Rows a test needs due are backdated and then sent with the memory sender
// in the same test; rows that end `failed` are moved to 2999 right after the check. Every
// heartbeat is a fetch spy: nothing reaches a real monitor.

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

const failBody = (ids: string) =>
  `Quote requests that could not be emailed: ${ids}. Open Supabase, Table editor, quote_requests, status failed.`

/** A heartbeat monitor that answers `status`. */
const monitor = (status = 200) => vi.fn<typeof fetch>(async () => new Response('OK', { status }))
/** Each heartbeat request as `<method> <url>`. */
const pings = (fetchFn: ReturnType<typeof monitor>) =>
  fetchFn.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`)

/** A `failed` row of this run, not yet reported, submitted in 2999 so no cron ever sends it. */
async function failedRow(): Promise<string> {
  const id = await submitted(later, MAX_NOTIFY_ATTEMPTS)
  await db.from('quote_requests').update({ status: 'failed' }).eq('id', id).throwOnError()
  return id
}

const reportedAt = async (id: string) => (await getQuote(db, id))!.failureReportedAt

test('retries only rows new for more than 2 minutes', async () => {
  const now = new Date()
  const email = createMemorySender()
  const fetchFn = monitor()
  const deps = testDeps({ email, heartbeatUrl: HB, fetchFn, now: () => now })
  const due = await submitted(new Date(now.getTime() - 3 * MINUTE))
  const recent = await submitted(new Date(now.getTime() - MINUTE))

  expect(await runNotifyRetries(deps)).toEqual({ attempted: 1, failed: [] })
  expect(await getQuote(db, due)).toMatchObject({ status: 'notified', notifyAttempts: 1 })
  expect(await getQuote(db, recent)).toMatchObject({ status: 'new', notifyAttempts: 0 })
  expect(email.sent.map((e) => e.idempotencyKey)).toEqual([`quote-owner/${due}/1`, `quote-customer/${due}/1`])
  expect(pings(fetchFn)).toEqual([`GET ${HB}`])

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
  const fetchFn = monitor()
  const deps = testDeps({ email: createMemorySender({ failWith: 'Resend is down' }), heartbeatUrl: HB, fetchFn, now: () => now })
  const id = await submitted(new Date(now.getTime() - 3 * MINUTE), MAX_NOTIFY_ATTEMPTS - 1)

  const result = await runNotifyRetries(deps)
  expect(await getQuote(db, id)).toMatchObject({ status: 'failed', notifyAttempts: 5, lastError: 'owner_email: Resend is down' })
  await quarantine(id)
  expect(result).toEqual({ attempted: 1, failed: [id] })
  expect(pings(fetchFn)).toEqual([`POST ${HB}/fail`])
  expect(fetchFn.mock.calls[0][1]?.body).toBe(failBody(id))
  expect(new Date((await reportedAt(id))!).toISOString()).toBe(now.toISOString())
})

test('a failure report the monitor did not accept is sent again by the next run', async () => {
  const deps = (fetchFn: ReturnType<typeof monitor>) => testDeps({ heartbeatUrl: HB, fetchFn })
  const id = await failedRow()
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const down = monitor(500)
    expect(await runNotifyRetries(deps(down))).toEqual({ attempted: 0, failed: [] })
    expect(pings(down)).toEqual([`POST ${HB}/fail`, `POST ${HB}/fail`])
    expect(await reportedAt(id)).toBeNull()
  } finally {
    logged.mockRestore()
  }

  const up = monitor()
  expect(await runNotifyRetries(deps(up))).toEqual({ attempted: 0, failed: [id] })
  expect(pings(up)).toEqual([`POST ${HB}/fail`])
  expect(up.mock.calls[0][1]?.body).toBe(failBody(id))
  expect(await reportedAt(id)).not.toBeNull()

  const quiet = monitor()
  expect(await runNotifyRetries(deps(quiet))).toEqual({ attempted: 0, failed: [] })
  expect(pings(quiet)).toEqual([`GET ${HB}`])
})

test('a failure a killed run never reported is reported by the next run before it sends anything', async () => {
  const now = new Date()
  // The killed run failed this row (its sender died after the fifth claim) and stopped before
  // it reported it.
  const died = await submitted(new Date(now.getTime() - 30 * MINUTE), MAX_NOTIFY_ATTEMPTS)
  await db
    .from('quote_requests')
    .update({ last_attempt_at: new Date(now.getTime() - 10 * MINUTE).toISOString() })
    .eq('id', died)
    .throwOnError()
  expect(await failExhausted(db, now, { kind: 'test', marker })).toEqual([died])
  await quarantine(died)
  // Failed and reported by an earlier run.
  const reported = await failedRow()
  await db
    .from('quote_requests')
    .update({ failure_reported_at: new Date(now.getTime() - HOUR).toISOString() })
    .eq('id', reported)
    .throwOnError()
  const due = await submitted(new Date(now.getTime() - 3 * MINUTE))

  const events: string[] = []
  const memory = createMemorySender()
  const email: EmailSender = { send: async (e) => (events.push('send'), memory.send(e)) }
  const fetchFn = vi.fn<typeof fetch>(async (url, init) => {
    events.push(`${init?.method ?? 'GET'} ${String(url)}`)
    return new Response('OK')
  })
  const result = await runNotifyRetries(testDeps({ email, heartbeatUrl: HB, fetchFn, now: () => now }))
  expect(await getQuote(db, due)).toMatchObject({ status: 'notified' })
  expect(result).toEqual({ attempted: 1, failed: [died] })
  expect(events).toEqual([`POST ${HB}/fail`, 'send', 'send'])
  expect(fetchFn.mock.calls[0][1]?.body).toBe(failBody(died))
  expect(await reportedAt(died)).not.toBeNull()
})

test('heartbeat success ping when nothing failed', async () => {
  const now = new Date()
  const fetchFn = monitor()
  const deps = testDeps({ heartbeatUrl: HB, fetchFn, now: () => now })
  const id = await submitted(new Date(now.getTime() - 3 * MINUTE))

  expect(await runNotifyRetries(deps)).toEqual({ attempted: 1, failed: [] })
  expect(await getQuote(db, id)).toMatchObject({ status: 'notified' })
  expect(pings(fetchFn)).toEqual([`GET ${HB}`])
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

test('the retry timer is set up in the database, and only the server can ask about it', async () => {
  const { data } = await db.rpc('notify_timer_status').single<{ scheduled: boolean }>().throwOnError()
  expect(data!.scheduled).toBe(true)
  expect((await anon.rpc('notify_timer_status')).error).not.toBeNull()
})
