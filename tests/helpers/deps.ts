import { randomInt } from 'node:crypto'
import { afterAll, afterEach } from 'vitest'
import { clientIp, hashIp } from '@/lib/server/crypto'
import type { Deps } from '@/lib/server/deps'
import { db, marker } from './db'
import { createMemorySender } from './memory-sender'

/** This run's client IP, in the documentation range 203.0.113.0/24. */
export const testIp = `203.0.113.${randomInt(1, 255)}`

// Every IP a request was posted from and every salt a Deps was built with, so cleanup can
// delete exactly the rate-limit rows the handlers made (their ip_hash carries no marker).
const ipsUsed = new Set<string>()
const saltsUsed = new Set<string>()

/** Deps wired to the real database with no Turnstile call, no email and no network. */
export function testDeps(over: Partial<Deps> = {}): Deps {
  const deps: Deps = {
    db,
    verifyTurnstile: async () => true,
    email: createMemorySender(),
    // The submit token's age is measured from the row's created_at, which the database sets
    // with the real time, so tests run on the real clock unless they pass their own.
    now: () => new Date(),
    // Unique to this run, so its IP hashes never match another run's or a real one.
    ipSalt: `${marker}:salt`,
    ownerEmail: 'owner@example.com',
    emailFrom: 'ADC Hauling <quotes@example.com>',
    heartbeatUrl: null,
    fetchFn: () => Promise.reject(new Error('testDeps: no network in tests')),
    // The crons' bulk queries see only this run's rows, never a real request.
    scope: { kind: 'test', marker },
    ...over,
  }
  saltsUsed.add(deps.ipSalt)
  return deps
}

/** A POST to /api/quotes with a JSON body (a string is sent as is), from `testIp` by default. */
export function post(body: unknown, headers: Record<string, string> = {}): Request {
  const h = new Headers({ 'content-type': 'application/json', 'x-forwarded-for': testIp, ...headers })
  ipsUsed.add(clientIp(h))
  return new Request('http://localhost/api/quotes', {
    method: 'POST',
    headers: h,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

/** The rate-limit key the handler stores for this IP. */
export const ipHashFor = (ip: string, deps: Deps) => hashIp(ip, deps.ipSalt)

async function cleanupRateLimits(): Promise<void> {
  const hashes = [...ipsUsed].flatMap((ip) => [...saltsUsed].map((salt) => hashIp(ip, salt)))
  if (hashes.length > 0) await db.from('rate_limits').delete().in('ip_hash', hashes).throwOnError()
}

afterEach(cleanupRateLimits)
afterAll(cleanupRateLimits)
