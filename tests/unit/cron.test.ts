import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from 'vitest'
import { GET as cleanupRoute, maxDuration as cleanupMaxDuration } from '@/app/api/cron/cleanup/route'
import { GET as notifyRoute, maxDuration as notifyMaxDuration } from '@/app/api/cron/notify/route'
import type { Deps } from '@/lib/server/deps'
import { isAuthorizedCron, pingHeartbeat, runNotifyRetries } from '@/lib/server/handlers/cron'
import { NOTIFY_LEASE_MS } from '@/lib/server/quotes-repo'

// Nothing here reaches a database, an email service or a heartbeat monitor: the repository,
// notifyQuote and getDeps are replaced, and every fetch is a fake.
const repo = vi.hoisted(() => ({
  failExhausted: vi.fn(),
  listDueForNotify: vi.fn(),
  listQuotesToDelete: vi.fn(),
  deleteQuotes: vi.fn(),
  deleteOldRateLimits: vi.fn(),
}))
const notify = vi.hoisted(() => ({ notifyQuote: vi.fn() }))
const deps = vi.hoisted(() => ({ getDeps: vi.fn() }))
vi.mock('@/lib/server/quotes-repo', async (importOriginal) => ({ ...(await importOriginal<object>()), ...repo }))
vi.mock('@/lib/server/notify', () => notify)
vi.mock('@/lib/server/deps', () => deps)

const SECRET = 'unit-cron-secret'
const HB = 'https://hb.example.com/ping/abc'
const now = new Date('2026-12-22T10:00:00Z')

const fakeDeps = (over: Partial<Deps> = {}): Deps => ({
  db: {} as SupabaseClient,
  verifyTurnstile: async () => true,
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

let logged: MockInstance<typeof console.error>

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET)
  deps.getDeps.mockImplementation(() => {
    throw new Error('getDeps must not run in this test')
  })
  repo.failExhausted.mockResolvedValue([])
  repo.listDueForNotify.mockResolvedValue([])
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

test('the notify route retries, pings the heartbeat with the failures and returns the run', async () => {
  const fetchFn = vi.fn(async () => new Response('OK'))
  const d = fakeDeps({ heartbeatUrl: HB, fetchFn: fetchFn as unknown as typeof fetch })
  deps.getDeps.mockReturnValue(d)
  repo.listDueForNotify.mockResolvedValue(['a'])
  notify.notifyQuote.mockResolvedValue('failed')

  const res = await notifyRoute(req(`Bearer ${SECRET}`))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ attempted: 1, failed: ['a'] })
  expect(fetchFn).toHaveBeenCalledWith(`${HB}/fail`, expect.objectContaining({ method: 'POST' }))
})

test('the cleanup route runs the cleanup and returns the count', async () => {
  deps.getDeps.mockReturnValue(fakeDeps())
  const res = await cleanupRoute(req(`Bearer ${SECRET}`))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ deleted: 0 })
  expect(repo.listQuotesToDelete).toHaveBeenCalledWith(expect.anything(), now, { kind: 'live' })
  expect(repo.deleteOldRateLimits).toHaveBeenCalledWith(expect.anything(), now, { kind: 'live' })
})

test('runNotifyRetries asks for at most 20 rows new for over 2 minutes, in its scope', async () => {
  const scope = { kind: 'test', marker: 'test-1-0123abcd' } as const
  const d = fakeDeps({ scope })
  await runNotifyRetries(d)
  expect(repo.listDueForNotify).toHaveBeenCalledWith(d.db, new Date('2026-12-22T09:58:00Z'), now, scope, 20)
  expect(repo.failExhausted).toHaveBeenCalledWith(d.db, now, scope)
})

test('runNotifyRetries keeps going past a row that rejects, and reports only this run’s failures', async () => {
  repo.failExhausted.mockResolvedValue(['exhausted'])
  repo.listDueForNotify.mockResolvedValue(['throws', 'fails', 'sent', 'later', 'skipped'])
  notify.notifyQuote.mockImplementation(async (id: string) => {
    if (id === 'throws') throw new TypeError('lan@example.com broke it')
    return { fails: 'failed', sent: 'notified', later: 'retry', skipped: 'skipped' }[id]
  })
  const d = fakeDeps()

  expect(await runNotifyRetries(d)).toEqual({ attempted: 5, failed: ['exhausted', 'fails'] })
  expect(notify.notifyQuote.mock.calls.map(([id]) => id)).toEqual(['throws', 'fails', 'sent', 'later', 'skipped'])
  for (const [, given] of notify.notifyQuote.mock.calls) expect(given).toBe(d)
  expect(logged).toHaveBeenCalledWith('notifyQuote failed', 'throws', 'TypeError')
  expect(JSON.stringify(logged.mock.calls)).not.toContain('lan@example.com')
})

test('heartbeat success ping when nothing failed', async () => {
  const fetchFn = vi.fn(async () => new Response('OK'))
  await pingHeartbeat(HB, [], fetchFn as unknown as typeof fetch)
  expect(fetchFn).toHaveBeenCalledTimes(1)
  expect(fetchFn).toHaveBeenCalledWith(HB, expect.not.objectContaining({ method: 'POST' }))
})

test('heartbeat failure report names only the request ids', async () => {
  const fetchFn = vi.fn(async () => new Response('OK'))
  await pingHeartbeat(HB, ['id-1', 'id-2'], fetchFn as unknown as typeof fetch)
  expect(fetchFn).toHaveBeenCalledTimes(1)
  expect(fetchFn).toHaveBeenCalledWith(
    `${HB}/fail`,
    expect.objectContaining({
      method: 'POST',
      body: 'Quote requests that could not be emailed: id-1, id-2. Open Supabase, Table editor, quote_requests, status failed.',
    }),
  )
})

test('no heartbeat URL, no ping', async () => {
  const fetchFn = vi.fn()
  await pingHeartbeat(null, [], fetchFn as unknown as typeof fetch)
  await pingHeartbeat(null, ['id-1'], fetchFn as unknown as typeof fetch)
  expect(fetchFn).not.toHaveBeenCalled()
})

test('a heartbeat that fails or answers with an error is logged, never thrown, and never logs the URL', async () => {
  const refused = vi.fn(async () => {
    throw new TypeError(`fetch failed for ${HB}`)
  })
  await expect(pingHeartbeat(HB, [], refused as unknown as typeof fetch)).resolves.toBeUndefined()
  const notFound = vi.fn(async () => new Response('nope', { status: 404 }))
  await expect(pingHeartbeat(HB, ['id-1'], notFound as unknown as typeof fetch)).resolves.toBeUndefined()
  expect(logged.mock.calls).toEqual([
    ['heartbeat ping failed', 'TypeError'],
    ['heartbeat ping failed', 404],
  ])
  expect(JSON.stringify(logged.mock.calls)).not.toContain('hb.example.com')
})

test('a heartbeat that never answers is given up after 10 seconds and aborted', async () => {
  vi.useFakeTimers()
  let signal: AbortSignal | null | undefined
  const hangs = vi.fn((_url: string, init?: RequestInit) => {
    signal = init?.signal
    return new Promise<Response>(() => {})
  })
  const settled = vi.fn()
  const ping = pingHeartbeat(HB, [], hangs as unknown as typeof fetch).then(settled)
  await vi.advanceTimersByTimeAsync(9_999)
  expect(settled).not.toHaveBeenCalled()
  expect(signal?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await ping
  expect(settled).toHaveBeenCalled()
  expect(signal?.aborted).toBe(true)
  expect(logged).toHaveBeenCalledWith('heartbeat ping failed', 'TimeoutError')
})
