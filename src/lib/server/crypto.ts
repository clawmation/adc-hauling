import 'server-only'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** SHA-256 hex of a submit token; only this is stored. */
export function hashToken(t: string): string {
  return createHash('sha256').update(t).digest('hex')
}

/** Whether the token hashes to the stored hash, compared in constant time. Any other length is a mismatch. */
export function tokenMatches(token: string, storedHash: string): boolean {
  const given = Buffer.from(hashToken(token))
  const stored = Buffer.from(storedHash)
  return given.length === stored.length && timingSafeEqual(given, stored)
}

/** A random submit token (32 bytes, base64url) and its hash. */
export function newSubmitToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashToken(token) }
}

/** HMAC-SHA256 hex of an IP address keyed by the salt, so stored hashes can't be reversed by guessing IPs. */
export function hashIp(ip: string, salt: string): string {
  return createHmac('sha256', salt).update(ip).digest('hex')
}

/** The client's address: the first `x-forwarded-for` entry (Vercel sets it), or 'unknown'. */
export function clientIp(h: Headers): string {
  return h.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
}
