import {
  MAX_EDGE,
  contentTypeFor,
  extOf,
  fallbackFor,
  fitWithin,
  sessionErrorFor,
  storageTimeoutMs,
  withType,
} from '@/lib/photos/plan'
import { createLimiter, singleFlight, withTimeout } from '@/lib/photos/queue'

test('fitWithin never upscales and keeps ratio', () => {
  expect(fitWithin(4032, 3024, 2000)).toEqual({ width: 2000, height: 1500 })
  expect(fitWithin(3024, 4032, 400)).toEqual({ width: 300, height: 400 })
  expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 })
  expect(MAX_EDGE).toBe(2000)
})

test('extOf', () => {
  expect(extOf({ name: 'IMG_1.HEIC', type: '' })).toBe('heic')
  expect(extOf({ name: 'a.jpeg', type: 'image/jpeg' })).toBe('jpg')
  expect(extOf({ name: 'photo', type: 'image/png' })).toBe('png')
  expect(extOf({ name: 'notes.pdf', type: 'application/pdf' })).toBeNull()
})

test('fallbackFor', () => {
  expect(fallbackFor({ size: 3e6, name: 'a.heic', type: 'image/heic' })).toEqual({ kind: 'original', ext: 'heic' })
  expect(fallbackFor({ size: 16 * 1024 * 1024, name: 'a.heic', type: 'image/heic' })).toEqual({ kind: 'reject', reason: 'tooBig' })
  expect(fallbackFor({ size: 10, name: 'a.txt', type: 'text/plain' })).toEqual({ kind: 'reject', reason: 'notImage' })
  expect(fallbackFor({ size: 16 * 1024 * 1024, name: 'a.txt', type: 'text/plain' })).toEqual({ kind: 'reject', reason: 'notImage' })
})

test('contentTypeFor comes from the ext', () => {
  expect(contentTypeFor('jpg')).toBe('image/jpeg')
  expect(contentTypeFor('png')).toBe('image/png')
  expect(contentTypeFor('webp')).toBe('image/webp')
  expect(contentTypeFor('heic')).toBe('image/heic')
  expect(contentTypeFor('heif')).toBe('image/heif')
  expect(contentTypeFor('gif')).toBe('image/gif')
})

test('sessionErrorFor maps statuses', () => {
  expect(sessionErrorFor(403)).toBe('turnstile')
  expect(sessionErrorFor(429)).toBe('rate_limited')
  expect(sessionErrorFor(401)).toBe('expired')
  expect(sessionErrorFor(410)).toBe('expired')
  expect(sessionErrorFor(400)).toBeNull()
  expect(sessionErrorFor(500)).toBeNull()
})

test('too_many_photos from more means the request is used up, like expired', () => {
  expect(sessionErrorFor(400, 'too_many_photos')).toBe('expired')
  expect(sessionErrorFor(400, 'invalid')).toBeNull()
  expect(sessionErrorFor(400, undefined)).toBeNull()
})

describe('storageTimeoutMs', () => {
  const MB = 1024 * 1024
  const blob = (bytes: number) => new Blob([new Uint8Array(bytes)])
  test('is at least 120 s', () => {
    expect(storageTimeoutMs(undefined)).toBe(120_000)
    expect(storageTimeoutMs(null)).toBe(120_000)
    expect(storageTimeoutMs('{"a":1}')).toBe(120_000)
    expect(storageTimeoutMs(blob(1 * MB))).toBe(120_000)
  })
  test('allows 32 KB/s for a large blob', () => {
    // 15 MB at 32 KB/s is 480 s
    expect(storageTimeoutMs(blob(15 * MB))).toBe(480_000)
  })
  test('sums every blob in a FormData body', () => {
    const fd = new FormData()
    fd.append('cacheControl', '3600')
    fd.append('', blob(8 * MB))
    fd.append('other', blob(8 * MB))
    expect(storageTimeoutMs(fd)).toBe(512_000)
  })
})

test('limiter never runs more than 3 at once and finishes every task', async () => {
  const limit = createLimiter(3)
  let running = 0
  let peak = 0
  const done: number[] = []
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      limit(async () => {
        running++
        peak = Math.max(peak, running)
        await new Promise((r) => setTimeout(r, 5))
        running--
        done.push(i)
      }),
    ),
  )
  expect(peak).toBe(3)
  expect(done).toHaveLength(10)
})

test('limiter frees the slot when a task rejects', async () => {
  const limit = createLimiter(1)
  const bad = limit(async () => {
    throw new Error('boom')
  })
  const good = limit(async () => 'ok')
  await expect(bad).rejects.toThrow('boom')
  await expect(good).resolves.toBe('ok')
})

test('singleFlight shares one promise and resets after a rejection', async () => {
  let calls = 0
  let fail = true
  const get = singleFlight(async () => {
    calls++
    await new Promise((r) => setTimeout(r, 5))
    if (fail) throw new Error('no')
    return calls
  })
  const [a, b] = await Promise.allSettled([get(), get()])
  expect(calls).toBe(1)
  expect(a.status).toBe('rejected')
  expect(b.status).toBe('rejected')
  fail = false
  await expect(get()).resolves.toBe(2)
  expect(calls).toBe(2)
})

test('withType relabels a blob with no type', () => {
  const blob = new Blob(['abc'], { type: '' })
  const out = withType(blob, contentTypeFor('heic'))
  expect(out.type).toBe('image/heic')
  expect(out.size).toBe(blob.size)
  const same = new Blob(['abc'], { type: 'image/jpeg' })
  expect(withType(same, 'image/jpeg')).toBe(same)
})

describe('withTimeout', () => {
  afterEach(() => vi.useRealTimers())
  test('rejects when the promise never settles', async () => {
    vi.useFakeTimers()
    const p = withTimeout(new Promise<never>(() => {}), 1000)
    const check = expect(p).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(1000)
    await check
  })
  test('passes through a result and clears the timer', async () => {
    vi.useFakeTimers()
    await expect(withTimeout(Promise.resolve(7), 1000)).resolves.toBe(7)
    expect(vi.getTimerCount()).toBe(0)
  })
})
