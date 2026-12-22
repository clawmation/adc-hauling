import { hashToken } from '@/lib/server/crypto'
import type { Deps } from '@/lib/server/deps'
import { SUBMIT_TOKEN_TTL_MS, handleStartQuote } from '@/lib/server/handlers/start-quote'
import { getQuote, submitQuote } from '@/lib/server/quotes-repo'
import { db, track } from '../helpers/db'
import { ipHashFor, post, testDeps, testIp } from '../helpers/deps'
import { tagAsTest } from '../helpers/quote-flow'

const HOUR = 3_600_000
const deps = testDeps()

const startBody = (over: Record<string, unknown> = {}) => ({
  action: 'start',
  form: 'quote',
  locale: 'en',
  turnstileToken: 't',
  website: '',
  photos: [{ ext: 'jpg', thumb: true }],
  ...over,
})

type Started = {
  quoteId: string
  submitToken: string
  uploads: { n: number; path: string; token: string; thumbPath: string | null; thumbToken: string | null }[]
}

/** Starts a request that must succeed, and tracks it so cleanup deletes it. */
async function started(body = startBody(), d: Deps = deps, headers?: Record<string, string>): Promise<Started> {
  const res = await handleStartQuote(post(body, headers), d)
  expect(res.status).toBe(200)
  const json = (await res.json()) as Started
  track(json.quoteId)
  return json
}

const more = (s: Started, photos: unknown[], over: Record<string, unknown> = {}) =>
  post({ action: 'more', quoteId: s.quoteId, submitToken: s.submitToken, photos, ...over })

const quoteRowsFrom = async (ip: string) => {
  const { count } = await db
    .from('quote_requests')
    .select('id', { count: 'exact', head: true })
    .eq('ip_hash', ipHashFor(ip, deps))
    .throwOnError()
  return count
}

const rateLimitRowsFrom = async (ip: string) => {
  const { count } = await db
    .from('rate_limits')
    .select('ip_hash', { count: 'exact', head: true })
    .eq('ip_hash', ipHashFor(ip, deps))
    .throwOnError()
  return count
}

test('start creates an uploading row with locale and slots', async () => {
  const res = await handleStartQuote(post(startBody({ locale: 'vi' })), deps)
  expect(res.status).toBe(200)
  const body = (await res.json()) as Started
  track(body.quoteId)
  expect(Object.keys(body).sort()).toEqual(['quoteId', 'submitToken', 'uploads'])
  expect(body.uploads).toHaveLength(1)
  expect(body.uploads[0]).toMatchObject({
    n: 0,
    path: `quotes/${body.quoteId}/0.jpg`,
    thumbPath: `quotes/${body.quoteId}/0-thumb.jpg`,
  })
  expect(body.uploads[0].token).toEqual(expect.any(String))
  expect(body.uploads[0].thumbToken).toEqual(expect.any(String))
  const row = await getQuote(db, body.quoteId)
  expect(row).toMatchObject({ status: 'uploading', locale: 'vi', kind: 'home', photoSlots: 1 })
  expect(row!.submitTokenHash).toBe(hashToken(body.submitToken))
  expect(row!.ipHash).toBe(ipHashFor(testIp, deps))
})

test('business account start has kind business_account and may have no photos', async () => {
  const body = await started(startBody({ form: 'business_account', photos: [] }))
  expect(body.uploads).toEqual([])
  expect(await getQuote(db, body.quoteId)).toMatchObject({ status: 'uploading', kind: 'business_account', photoSlots: 0 })
})

test('photo numbers come from the server, never the browser', async () => {
  const body = await started(startBody({ photos: [{ n: 7, ext: 'png', thumb: false }, { n: 7, ext: 'jpg', thumb: true }] }))
  expect(body.uploads.map((u) => [u.n, u.path])).toEqual([
    [0, `quotes/${body.quoteId}/0.png`],
    [1, `quotes/${body.quoteId}/1.jpg`],
  ])
})

test('honeypot filled → 400 and no row', async () => {
  const res = await handleStartQuote(post(startBody({ website: 'http://spam' })), deps)
  expect(res.status).toBe(400)
  expect(await res.json()).toEqual({ error: 'invalid' })
  expect(await quoteRowsFrom(testIp)).toBe(0)
  expect(await rateLimitRowsFrom(testIp)).toBe(0)
})

test('invalid requests → 400 invalid, with no details', async () => {
  const bad = [
    'not json',
    { ...startBody(), locale: 'fr' },
    { ...startBody(), photos: [{ ext: 'svg', thumb: true }] },
    { ...startBody(), photos: Array.from({ length: 11 }, () => ({ ext: 'jpg', thumb: true })) },
    { action: 'more', quoteId: 'nope', submitToken: 'x', photos: [{ ext: 'jpg', thumb: true }] },
  ]
  for (const b of bad) {
    const res = await handleStartQuote(post(b), deps)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid' })
  }
  expect(await quoteRowsFrom(testIp)).toBe(0)
})

test('turnstile failure → 403', async () => {
  const seen: [string, string][] = []
  const failing = testDeps({
    verifyTurnstile: async (token, ip) => {
      seen.push([token, ip])
      return false
    },
  })
  const res = await handleStartQuote(post(startBody({ turnstileToken: 'tok-1' })), failing)
  expect(res.status).toBe(403)
  expect(await res.json()).toEqual({ error: 'turnstile' })
  expect(seen).toEqual([['tok-1', testIp]])
  expect(await quoteRowsFrom(testIp)).toBe(0)
})

test('sixth start in an hour from one IP → 429', async () => {
  // Pinned to the start of the current hour, so the six starts can't straddle two windows.
  const hourStart = new Date(Math.floor(Date.now() / HOUR) * HOUR)
  const pinned = testDeps({ now: () => hourStart })
  for (let i = 0; i < 5; i++) await started(startBody(), pinned)
  const res = await handleStartQuote(post(startBody()), pinned)
  expect(res.status).toBe(429)
  expect(await res.json()).toEqual({ error: 'rate_limited' })
  expect(await quoteRowsFrom(testIp)).toBe(5)
  // another IP is unaffected
  const otherIp = testIp.endsWith('.1') ? '203.0.113.2' : '203.0.113.1'
  await started(startBody(), pinned, { 'x-forwarded-for': `${otherIp}, 10.0.0.1` })
})

test('more photos with the token', async () => {
  const s = await started()
  const res = await handleStartQuote(more(s, [{ ext: 'png', thumb: true }, { ext: 'heic', thumb: false }]), deps)
  expect(res.status).toBe(200)
  const body = await res.json()
  expect(Object.keys(body)).toEqual(['uploads'])
  expect(body.uploads).toMatchObject([
    { n: 1, path: `quotes/${s.quoteId}/1.png`, thumbPath: `quotes/${s.quoteId}/1-thumb.jpg` },
    { n: 2, path: `quotes/${s.quoteId}/2.heic`, thumbPath: null, thumbToken: null },
  ])
  expect((await getQuote(db, s.quoteId))!.photoSlots).toBe(3)
})

test('more photos with a wrong token → 401, after 2 hours → 410', async () => {
  const s = await started()
  const photos = [{ ext: 'jpg', thumb: true }]

  const wrong = await handleStartQuote(more(s, photos, { submitToken: 'wrong' }), deps)
  expect(wrong.status).toBe(401)
  expect(await wrong.json()).toEqual({ error: 'token' })
  const unknown = await handleStartQuote(more(s, photos, { quoteId: crypto.randomUUID() }), deps)
  expect(unknown.status).toBe(401)
  expect(await unknown.json()).toEqual({ error: 'token' })

  // Measured from the row's created_at, so local clock skew can't move the boundary.
  const createdAt = Date.parse((await getQuote(db, s.quoteId))!.createdAt)
  const late = await handleStartQuote(more(s, photos), testDeps({ now: () => new Date(createdAt + SUBMIT_TOKEN_TTL_MS + 1000) }))
  expect(late.status).toBe(410)
  expect(await late.json()).toEqual({ error: 'expired' })
  // a clock that can't be read counts as expired
  const unreadable = await handleStartQuote(more(s, photos), testDeps({ now: () => new Date(Number.NaN) }))
  expect(unreadable.status).toBe(410)
  // exactly 2 hours is still in time
  const edge = await handleStartQuote(more(s, photos), testDeps({ now: () => new Date(createdAt + SUBMIT_TOKEN_TTL_MS) }))
  expect(edge.status).toBe(200)

  expect((await getQuote(db, s.quoteId))!.photoSlots).toBe(2)
})

test('more photos after the request was submitted → 410', async () => {
  const s = await started()
  // Tagged so the stale-row sweep finds it, and submitted far in the future, so if this run
  // is killed the row is never due for the notify cron.
  await tagAsTest(s.quoteId)
  expect(await submitQuote(db, s.quoteId, {}, [], new Date('2999-01-01T00:00:00Z'))).toBe(true)
  const res = await handleStartQuote(more(s, [{ ext: 'jpg', thumb: true }]), deps)
  expect(res.status).toBe(410)
  expect(await res.json()).toEqual({ error: 'expired' })
  expect((await getQuote(db, s.quoteId))!.photoSlots).toBe(1)
})

test('more photos past 30 slots → 400 too_many_photos', async () => {
  const s = await started(startBody({ photos: [] }))
  // Test setup only: as if 29 photos had been requested.
  await db.from('quote_requests').update({ photo_slots: 29 }).eq('id', s.quoteId).throwOnError()
  const two = [{ ext: 'jpg', thumb: false }, { ext: 'jpg', thumb: false }]
  const over = await handleStartQuote(more(s, two), deps)
  expect(over.status).toBe(400)
  expect(await over.json()).toEqual({ error: 'too_many_photos' })
  const last = await handleStartQuote(more(s, two.slice(1)), deps)
  expect(last.status).toBe(200)
  expect((await last.json()).uploads).toMatchObject([{ n: 29, path: `quotes/${s.quoteId}/29.jpg` }])
})

test('original upload gets no thumb target', async () => {
  const body = await started(startBody({ photos: [{ ext: 'heic', thumb: false }] }))
  expect(body.uploads).toEqual([
    { n: 0, path: `quotes/${body.quoteId}/0.heic`, token: expect.any(String), thumbPath: null, thumbToken: null },
  ])
})
