import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { attemptTimer } from '@/lib/attempt-timer'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test('fires once after the full window', () => {
  const expire = vi.fn()
  attemptTimer(50_000, expire)
  vi.advanceTimersByTime(49_999)
  expect(expire).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(expire).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(200_000)
  expect(expire).toHaveBeenCalledTimes(1)
})

test('a paused timer never fires, however long the challenge takes', () => {
  const expire = vi.fn()
  const t = attemptTimer(50_000, expire)
  vi.advanceTimersByTime(40_000)
  t.pause()
  vi.advanceTimersByTime(10 * 60_000)
  expect(expire).not.toHaveBeenCalled()
})

test('resume gives a fresh full window', () => {
  const expire = vi.fn()
  const t = attemptTimer(50_000, expire)
  vi.advanceTimersByTime(45_000)
  t.pause()
  vi.advanceTimersByTime(120_000)
  t.resume()
  vi.advanceTimersByTime(49_999)
  expect(expire).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(expire).toHaveBeenCalledTimes(1)
})

test('resume on a running timer does not restart it', () => {
  const expire = vi.fn()
  const t = attemptTimer(50_000, expire)
  vi.advanceTimersByTime(30_000)
  t.resume()
  vi.advanceTimersByTime(20_000)
  expect(expire).toHaveBeenCalledTimes(1)
})

test('after clear, or after it fired, nothing starts it again', () => {
  const cleared = vi.fn()
  const a = attemptTimer(50_000, cleared)
  a.clear()
  a.resume()
  vi.advanceTimersByTime(200_000)
  expect(cleared).not.toHaveBeenCalled()

  const fired = vi.fn()
  const b = attemptTimer(50_000, fired)
  vi.advanceTimersByTime(50_000)
  b.pause()
  b.resume()
  vi.advanceTimersByTime(200_000)
  expect(fired).toHaveBeenCalledTimes(1)
})
