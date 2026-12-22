import type { SupabaseClient } from '@supabase/supabase-js'
import { deleteQuoteFolder } from '@/lib/server/photo-storage'

const HOUR = 3_600_000

/**
 * True for an ip_hash that a test run made (`test-<ms>-<8 hex>`, see `marker` in db.ts) more
 * than an hour before `nowMs`. Real hashes are 64 hex characters, so they never match.
 */
export function isStaleTestHash(ipHash: string, nowMs: number): boolean {
  const ms = /^test-(\d+)-[0-9a-f]{8}(?::|$)/.exec(ipHash)?.[1]
  return ms !== undefined && Number(ms) < nowMs - HOUR
}

/**
 * Deletes what killed test runs left behind: `quote_requests` rows (with their photo folders)
 * and `rate_limits` rows whose test marker is over an hour old. The age comes from the marker,
 * not `created_at`, so rows another run is using right now, even backdated ones, are kept.
 */
export async function sweepStaleTestRows(db: SupabaseClient, nowMs: number): Promise<void> {
  const { data: quotes } = await db.from('quote_requests').select('id, ip_hash').like('ip_hash', 'test-%').throwOnError()
  const ids = quotes.filter((q) => isStaleTestHash(q.ip_hash, nowMs)).map((q) => q.id as string)
  for (const id of ids) await deleteQuoteFolder(db, id)
  if (ids.length > 0) await db.from('quote_requests').delete().in('id', ids).throwOnError()

  const { data: limits } = await db.from('rate_limits').select('ip_hash').like('ip_hash', 'test-%').throwOnError()
  const hashes = [...new Set(limits.map((r) => r.ip_hash as string).filter((h) => isStaleTestHash(h, nowMs)))]
  if (hashes.length > 0) await db.from('rate_limits').delete().in('ip_hash', hashes).throwOnError()
}
