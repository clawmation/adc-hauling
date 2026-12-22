import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from 'vitest'
import { GET as cleanupRoute, maxDuration as cleanupMaxDuration } from '@/app/api/cron/cleanup/route'
import { GET as notifyRoute, maxDuration as notifyMaxDuration } from '@/app/api/cron/notify/route'
import type { Deps } from '@/lib/server/deps'
import { isAuthorizedCron, reportFailures, runCleanup, runNotifyRetries } from '@/lib/server/handlers/cron'
import { NOTIFY_LEASE_MS } from '@/lib/server/quotes-repo'

// Nothing here reaches a database, an email service or a heartbeat monitor: the repository,
// notifyQuote and getDeps are replaced, and every fetch is a fake.
const repo = vi.hoisted(() => ({
  failExhausted: vi.fn(),
  listDueForNotify: vi.fn(),
  listUnreportedFailures: vi.fn(),
  markFailuresReported: vi.fn(),
  listQuotesToDelete: vi.fn(),
  deleteQuotes: vi.fn(),
  deleteOldRateLimits: vi.fn(),
}))
const notify = vi.hoisted(() => ({ notifyQuote: vi.fn() }))
const deps = vi.hoisted(() => ({ getDeps: vi.fn() }))
const storage = vi.hoisted(() => ({ deleteQuoteFolder: vi.fn() }))
vi.mock('@/lib/server/quotes-repo', async (importOriginal) => ({ ...(await importOriginal<object>()), ...repo }))
vi.mock('@/lib/server/notify', () => notify)
vi.mock('@/lib/server/deps', () => deps)
vi.mock('@/lib/server/photo-storage', async (importOriginal) => ({ ...(await importOriginal<object>()), ...storage }))

const SECRET = 'unit-cron-secret'
const HB = 'https://hb.example.com/ping/abc'
const now = new Date('2026-12-22T10:00:00Z')
const failBody = (ids: string) =>
  `Quote requests that could not be emailed: ${ids}. Open Supabase, Table editor, quote_requests, status failed.`

const fakeDeps = (over: Partial<Deps> = {}): Deps => ({
  db: {} as SupabaseClient,
  email: { send: async () => ({ ok: true }) },
  now: () => now,
  ipSalt: 'unit-salt',
  ownerEmail: 'owner@example.com',
  emailFrom: 'ADC Hauling <quotes@example.com>',
  heartbeatUrl: null,
  fetchFn: () => Promise.reject(new Error('no network in unit tests')),
  scope: { kind: 'live' },
  ...over,
})

/** A heartbeat monitor that answers `status`. */
const monitor = (status = 200) => vi.fn<typeof fetch>(async () => new Response('OK', { status }))
/** Each heartbeat request as `<method> <url>`. */
const pings = (fetchFn: ReturnType<typeof monitor>) =>
  fetchFn.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`)

let logged: MockInstance<typeof console.error>

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET)
  deps.getDeps.mockImplementation(() => {
    throw new Error('getDeps must not run in this test')
  })
  repo.failExhausted.mockResolvedValue([])
  repo.listDueForNotify.mockResolvedValue([])
  repo.listUnreportedFailures.mockResolvedValue([])
  repo.markFailuresReported.mockResolvedValue(undefined)
  repo.listQuotesToDelete.mockResolvedValue([])
  logged = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  logged.mockRestore()
})

const req = (authorization?: string) =>
  new Request('http://localhost/api/cron/notify', { headers: authorization ? { authorization } : {} })

test('cron routes reject missing or wrong secret', () => {
  expect(isAuthorizedCron(req('Bearer nope'), 's')).toBe(false)
  expect(isAuthorizedCron(req('Bearer s'), '')).toBe(false)
  expect(isAuthorizedCron(req('Bearer '), '')).toBe(false)
  expect(isAuthorizedCron(req(), 's')).toBe(false)
  expect(isAuthorizedCron(req('s'), 's')).toBe(false)
  expect(isAuthorizedCron(req('Bearer s2'), 's')).toBe(false)
  expect(isAuthorizedCron(req('bearer s'), 's')).toBe(false)
  expect(isAuthorizedCron(req('Bearer s'), 's')).toBe(true)
})

test('both cron routes answer 401 with no body, before reading any other setting', async () => {
  for (const route of [notifyRoute, cleanupRoute]) {
    for (const auth of [undefined, 'Bearer nope', `Bearer ${SECRET}x`, SECRET]) {
      const res = await route(req(auth))
      expect(res.status).toBe(401)
      expect(await res.text()).toBe('')
    }
  }
  expect(deps.getDeps).not.toHaveBeenCalled()
})

test('a cron route without CRON_SECRET refuses to run, naming the variable', async () => {
  vi.stubEnv('CRON_SECRET', '')
  for (const route of [notifyRoute, cleanupRoute])
    await expect(route(req('Bearer '))).rejects.toThrow('Missing environment variable CRON_SECRET')
  expect(deps.getDeps).not.toHaveBeenCalled()
})

test('both cron routes stop well inside the claim lease', () => {
  expect(notifyMaxDuration).toBe(60)
  expect(cleanupMaxDuration).toBe(60)
  expect(notifyMaxDuration * 1000).toBeLessThan(NOTIFY_LEASE_MS)
})

test('the notify route runs the retries, reports the failures and returns the run', async () => {
  const fetchFn = monitor()
  deps.getDeps.mockReturnValue(fakeDeps({ heartbeatUrl: HB, fetchFn }))
  repo.listDueForNotify.mockResolvedValue(['a'])
  notify.notifyQuote.mockResolvedValue('failed')
  repo.listUnreportedFailures.mockResolvedValueOnce([]).mockResolvedValueOnce(['a'])

  const res = await notifyRoute(req(`Bearer ${SECRET}`))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ attempted: 1, failed: ['a'] })
  expect(pings(fetchFn)).toEqual([`POST ${HB}/fail`])
})

test('the cleanup route runs the cleanup and returns the count', async () => {
  deps.getDeps.mockReturnValue(fakeDeps())
  const res = await cleanupRoute(req(`Bearer ${SECRET}`))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ deleted: 0 })
  expect(repo.listQuotesToDelete).toHaveBeenCalledWith(expect.anything(), now, { kind: 'live' })
  expect(repo.deleteOldRateLimits).toHaveBeenCalledWith(expect.anything(), now, { kind: 'live' })
})

test('while email is off, runNotifyRetries sends nothing and does not tell the monitor all is well', async () => {
  const fetchFn = monitor()
  expect(await runNotifyRetries(fakeDeps({ email: null, heartbeatUrl: HB, fetchFn }))).toEqual({ attempted: 0, failed: [] })
  expect(fetchFn).not.toHaveBeenCalled()
  expect(repo.listDueForNotify).not.toHaveBeenCalled()
  expect(notify.notifyQuote).not.toHaveBeenCalled()
})

test('runNotifyRetries fails exhausted rows, reports, sends up to 20 rows new for over 2 minutes, then reports again', async () => {
  const scope = { kind: 'test', marker: 'test-1-0123abcd' } as const
  const d = fakeDeps({ scope, heartbeatUrl: HB, fetchFn: monitor() })
  repo.listDueForNotify.mockResolvedValue(['a'])
  notify.notifyQuote.mockResolvedValue('notified')

  await runNotifyRetries(d)
  expect(repo.failExhausted).toHaveBeenCalledWith(d.db, now, scope)
  expect(repo.listDueForNotify).toHaveBeenCalledWith(d.db, new Date('2026-12-22T09:58:00Z'), now, scope, 20)
  expect(repo.listUnreportedFailures.mock.calls).toEqual([[d.db, scope], [d.db, scope]])
  const [firstReport, secondReport] = repo.listUnreportedFailures.mock.invocationCallOrder
  expect(repo.failExhausted.mock.invocationCallOrder[0]).toBeLessThan(firstReport)
  expect(firstReport).toBeLessThan(repo.listDueForNotify.mock.invocationCallOrder[0])
  expect(notify.notifyQuote.mock.invocationCallOrder[0]).toBeLessThan(secondReport)
})

test('runNotifyRetries keeps going past a row that rejects, logging only its id and the error name', async () => {
  repo.listDueForNotify.mockResolvedValue(['throws', 'sent'])
  notify.notifyQuote.mockImplementation(async (id: string) => {
    if (id === 'throws') throw new TypeError('lan@example.com broke it')
    return 'notified'
  })
  const d = fakeDeps()

  expect(await runNotifyRetries(d)).toEqual({ attempted: 2, failed: [] })
  expect(notify.notifyQuote.mock.calls).toEqual([['throws', d], ['sent', d]])
  expect(logged).toHaveBeenCalledWith('notifyQuote failed', 'throws', 'TypeError')
  expect(JSON.stringify(logged.mock.calls)).not.toContain('lan@example.com')
})

test('runNotifyRetries starts no new row once 20 seconds of the run have passed', async () => {
  repo.listDueForNotify.mockResolvedValue(['a', 'b', 'c'])
  for (const [spent, started] of [
    [{ a: 20_000, b: 0, c: 0 }, ['a']],
    [{ a: 19_999, b: 1, c: 0 }, ['a', 'b']],
  ] as const) {
    notify.notifyQuote.mockClear()
    let t = now.getTime()
    notify.notifyQuote.mockImplementation(async (id: 'a' | 'b' | 'c') => {
      t += spent[id]
      return 'notified'
    })
    expect(await runNotifyRetries(fakeDeps({ now: () => new Date(t) }))).toEqual({ attempted: started.length, failed: [] })
    expect(notify.notifyQuote.mock.calls.map(([id]) => id)).toEqual(started)
  }
})

test('heartbeat success ping when nothing failed and nothing is left to report', async () => {
  const fetchFn = monitor()
  repo.listDueForNotify.mockResolvedValue(['a'])
  notify.notifyQuote.mockResolvedValue('retry')
  expect(await runNotifyRetries(fakeDeps({ heartbeatUrl: HB, fetchFn }))).toEqual({ attempted: 1, failed: [] })
  expect(pings(fetchFn)).toEqual([`GET ${HB}`])
})

test('failures are posted to /fail with their ids only and stamped, and the run sends no success ping', async () => {
  const fetchFn = monitor()
  const d = fakeDeps({ heartbeatUrl: HB, fetchFn })
  repo.listUnreportedFailures.mockResolvedValueOnce(['old']).mockResolvedValueOnce(['id-1', 'id-2'])

  expect(await runNotifyRetries(d)).toEqual({ attempted: 0, failed: ['old', 'id-1', 'id-2'] })
  expect(pings(fetchFn)).toEqual([`POST ${HB}/fail`, `POST ${HB}/fail`])
  expect(fetchFn.mock.calls.map(([, init]) => init?.body)).toEqual([failBody('old'), failBody('id-1, id-2')])
  expect(repo.markFailuresReported.mock.calls).toEqual([
    [d.db, ['old'], now],
    [d.db, ['id-1', 'id-2'], now],
  ])
})

test('a failure report the monitor does not accept is not stamped, sends no success ping, and is never thrown', async () => {
  const refused = vi.fn<typeof fetch>(async () => {
    throw new TypeError(`fetch failed for ${HB}`)
  })
  for (const fetchFn of [monitor(500), refused]) {
    repo.listUnreportedFailures.mockResolvedValue(['id-1'])
    expect(await runNotifyRetries(fakeDeps({ heartbeatUrl: HB, fetchFn }))).toEqual({ attempted: 0, failed: [] })
    expect(pings(fetchFn)).toEqual([`POST ${HB}/fail`, `POST ${HB}/fail`])
  }
  expect(repo.markFailuresReported).not.toHaveBeenCalled()
  expect(logged.mock.calls).toEqual([
    ['heartbeat ping failed', 500],
    ['heartbeat ping failed', 500],
    ['heartbeat ping failed', 'TypeError'],
    ['heartbeat ping failed', 'TypeError'],
  ])
  expect(JSON.stringify(logged.mock.calls)).not.toContain('hb.example.com')
})

test('without a heartbeat URL, failures stay unreported and nothing is sent', async () => {
  repo.listUnreportedFailures.mockResolvedValue(['id-1'])
  expect(await reportFailures(fakeDeps(), now)).toEqual({ reported: [], ok: false })
  expect(repo.markFailuresReported).not.toHaveBeenCalled()
})

test('with nothing to report, reportFailures is ok and sends nothing', async () => {
  const fetchFn = monitor()
  expect(await reportFailures(fakeDeps({ heartbeatUrl: HB, fetchFn }), now)).toEqual({ reported: [], ok: true })
  expect(fetchFn).not.toHaveBeenCalled()
})

test('a database error while reporting is logged by name, the rows are still sent, and no success ping goes out', async () => {
  const fetchFn = monitor()
  repo.listUnreportedFailures.mockRejectedValue(new Error('db down for lan@example.com'))
  repo.listDueForNotify.mockResolvedValue(['a'])
  notify.notifyQuote.mockResolvedValue('notified')
  expect(await runNotifyRetries(fakeDeps({ heartbeatUrl: HB, fetchFn }))).toEqual({ attempted: 1, failed: [] })
  expect(notify.notifyQuote).toHaveBeenCalledTimes(1)
  expect(fetchFn).not.toHaveBeenCalled()
  expect(logged.mock.calls).toEqual([
    ['failure report failed', 'Error'],
    ['failure report failed', 'Error'],
  ])
})

test('a report that reached the monitor but could not be stamped counts as reported, and is not ok', async () => {
  const fetchFn = monitor()
  repo.listUnreportedFailures.mockResolvedValue(['id-1'])
  repo.markFailuresReported.mockRejectedValue(new Error('db down'))
  expect(await reportFailures(fakeDeps({ heartbeatUrl: HB, fetchFn }), now)).toEqual({ reported: ['id-1'], ok: false })
  expect(logged).toHaveBeenCalledWith('failure report failed', 'Error')
})

test('a failure report the monitor never answers is given up after 10 seconds and aborted', async () => {
  vi.useFakeTimers()
  repo.listUnreportedFailures.mockResolvedValue(['id-1'])
  let signal: AbortSignal | null | undefined
  const hangs = vi.fn<typeof fetch>((_url, init) => {
    signal = init?.signal
    return new Promise<Response>(() => {})
  })
  const settled = vi.fn()
  const report = reportFailures(fakeDeps({ heartbeatUrl: HB, fetchFn: hangs }), now).then(settled)
  await vi.advanceTimersByTimeAsync(9_999)
  expect(settled).not.toHaveBeenCalled()
  expect(signal?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await report
  expect(settled).toHaveBeenCalledWith({ reported: [], ok: false })
  expect(signal?.aborted).toBe(true)
  expect(logged).toHaveBeenCalledWith('heartbeat ping failed', 'TimeoutError')
  expect(repo.markFailuresReported).not.toHaveBeenCalled()
})

test('cleanup keeps going past a request that fails, still clears the rate limits, then fails the run', async () => {
  repo.listQuotesToDelete.mockResolvedValue(['a', 'folder-fails', 'row-fails', 'd'])
  storage.deleteQuoteFolder.mockImplementation(async (_db: unknown, id: string) => {
    if (id === 'folder-fails') throw new TypeError('storage down for lan@example.com')
  })
  repo.deleteQuotes.mockImplementation(async (_db: unknown, ids: string[]) => {
    if (ids[0] === 'row-fails') throw new Error('db down')
  })
  const d = fakeDeps()

  await expect(runCleanup(d)).rejects.toThrow('cleanup: 2 of 4 requests could not be deleted')
  expect(storage.deleteQuoteFolder.mock.calls.map(([, id]) => id)).toEqual(['a', 'folder-fails', 'row-fails', 'd'])
  // a row whose folder could not be deleted is kept, so the next run still finds the folder
  expect(repo.deleteQuotes.mock.calls.map(([, ids]) => ids)).toEqual([['a'], ['row-fails'], ['d']])
  expect(repo.deleteOldRateLimits).toHaveBeenCalledWith(d.db, now, { kind: 'live' })
  expect(logged.mock.calls).toEqual([
    ['cleanup failed', 'folder-fails', 'TypeError'],
    ['cleanup failed', 'row-fails', 'Error'],
  ])
  expect(JSON.stringify(logged.mock.calls)).not.toContain('lan@example.com')
})

test('cleanup with nothing failing returns the count', async () => {
  repo.listQuotesToDelete.mockResolvedValue(['a', 'b'])
  expect(await runCleanup(fakeDeps())).toEqual({ deleted: 2 })
  expect(repo.deleteQuotes.mock.calls.map(([, ids]) => ids)).toEqual([['a'], ['b']])
  expect(logged).not.toHaveBeenCalled()
})
