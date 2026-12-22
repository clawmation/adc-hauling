import { expect, test } from 'vitest'
import { isStaleTestHash } from '../helpers/sweep'

const now = Date.parse('2026-12-21T12:00:00Z')
const HOUR = 3_600_000
const old = now - HOUR - 1
const recent = now - HOUR + 1000

test('only test markers over an hour old are stale', () => {
  expect(isStaleTestHash(`test-${old}-0a1b2c3d`, now)).toBe(true)
  expect(isStaleTestHash(`test-${old}-0a1b2c3d:quote`, now)).toBe(true)
  expect(isStaleTestHash(`test-${recent}-0a1b2c3d:quote`, now)).toBe(false)
  expect(isStaleTestHash(`test-${now}-0a1b2c3d`, now)).toBe(false)
})

test('anything that is not a test marker is never stale', () => {
  for (const hash of [
    'a'.repeat(64),
    `test-${old}`,
    `test-${old}-0A1B2C3D`,
    `test-${old}-0a1b2c3`,
    `test-${old}-0a1b2c3dx`,
    `xtest-${old}-0a1b2c3d`,
    `test-abc-0a1b2c3d`,
    '',
  ])
    expect(isStaleTestHash(hash, now), hash).toBe(false)
})
