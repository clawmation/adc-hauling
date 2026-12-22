// Playwright's side of the production-database rules (see tests/helpers/db.ts for vitest's).
// The app under test is the real server, so the rows it makes carry a real-looking ip_hash. Each
// test sends its own documentation-range IP, every request id is tagged with this run's marker
// the moment the server returns it, and cleanup deletes exactly those rows (and any untagged row
// from this run's IPs), their files, their rate-limit rows and their outbox mail.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { hashIp } from '@/lib/server/crypto'
import { deleteQuoteFolder, listUploaded } from '@/lib/server/photo-storage'
import { createServiceClient } from '@/lib/server/supabase'
import { assertEnvTestTarget } from '../helpers/target-guard'

assertEnvTestTarget()

/** Unique to this worker's run; the stale sweep recognises it. */
export const marker = `test-${Date.now()}-${randomBytes(4).toString('hex')}`
export const db = createServiceClient()

const OUTBOX = '.outbox'
const quoteIds = new Set<string>()
const usedIps = new Set<string>()
let started = 0
let nextIp = 0

/**
 * A documentation-range IP (RFC 5737) for one test, unique among the workers running at once,
 * so the 5 starts an hour limit never trips and its rows can be deleted exactly.
 */
export function testIp(parallelIndex: number): string {
  const i = parallelIndex * 32 + (nextIp++ % 32)
  const ip = i < 254 ? `198.51.100.${i + 1}` : `203.0.113.${i - 253}`
  usedIps.add(ip)
  return ip
}

/** Tags a request the server just made, before the browser learns its id, and tracks it for cleanup. */
async function tag(id: string): Promise<void> {
  quoteIds.add(id)
  await db.from('quote_requests').update({ ip_hash: `${marker}:e2e` }).eq('id', id).throwOnError()
}

/**
 * Sends the app's own /api/quotes requests from `ip` (never Supabase's or Cloudflare's, which
 * would then need a CORS preflight). A start's response waits until its row is tagged.
 * Returns the ids this page started, in order.
 */
export async function routeFromIp(page: Page, ip: string): Promise<string[]> {
  const ids: string[] = []
  const origin = new URL(test.info().project.use.baseURL!).origin
  await page.route(
    (url) => url.origin === origin && url.pathname.startsWith('/api/quotes'),
    async (route) => {
      const headers = { ...route.request().headers(), 'x-forwarded-for': ip }
      let action: unknown
      try {
        action = route.request().postDataJSON()?.action
      } catch {
        action = undefined
      }
      if (action !== 'start') return route.continue({ headers })
      const response = await route.fetch({ headers })
      if (response.ok()) {
        const { quoteId } = (await response.json()) as { quoteId: string }
        await tag(quoteId)
        ids.push(quoteId)
        started++
      }
      return route.fulfill({ response })
    },
  )
  return ids
}

export type QuoteRow = { id: string; status: string; locale: string; kind: string; zip: string | null; phone: string | null; name: string | null; email: string | null; address: string | null; description: string | null }

export async function getRow(id: string): Promise<QuoteRow> {
  const { data } = await db.from('quote_requests').select('id, status, locale, kind, zip, name, phone, email, address, description').eq('id', id).single().throwOnError()
  return data as QuoteRow
}

/** Waits until the email sent after the response has marked the request notified (outbox sender). */
export async function waitNotified(id: string): Promise<void> {
  await expect.poll(async () => (await getRow(id)).status, { timeout: 30_000, intervals: [250, 500, 1000] }).toBe('notified')
}

type Mail = { idempotencyKey: string; subject: string; text: string; to: string }

/** The outbox mail for one request, found by the id in its idempotency key, never by age. */
export function outboxFor(id: string): Mail[] {
  if (!existsSync(OUTBOX)) return []
  return readdirSync(OUTBOX)
    .filter((f) => f.endsWith('.json') && f.includes(id))
    .map((f) => JSON.parse(readFileSync(join(OUTBOX, f), 'utf8')) as Mail)
    .filter((m) => m.idempotencyKey.split('/')[1] === id)
}

/**
 * Deletes what this worker made, then checks it is gone: tracked rows and their folders, rows the
 * server made from this run's IPs that were never tagged (a start cut off mid-flight), the used
 * IPs' rate-limit rows and the tracked requests' outbox mail. Every delete runs before any check,
 * and every problem is collected and thrown together at the end.
 */
export async function cleanup(): Promise<void> {
  const problems: string[] = []
  const step = async (what: string, fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (e) {
      problems.push(`${what}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const salt = process.env.IP_HASH_SALT
  if (!salt) throw new Error('IP_HASH_SALT is not set')
  // Only test traffic ever comes from these documentation-range addresses, so their hashes match no real row.
  const hashes = [...usedIps].flatMap((ip) => [hashIp(ip, salt), hashIp(`pickup:${ip}`, salt)])

  // Deletes.
  if (hashes.length > 0)
    await step('find untagged requests from the test IPs', async () => {
      const { data } = await db.from('quote_requests').select('id').in('ip_hash', hashes).throwOnError()
      for (const row of data) quoteIds.add(row.id as string)
    })
  const ids = [...quoteIds]
  for (const id of ids) await step(`delete folder of ${id}`, () => deleteQuoteFolder(db, id))
  if (ids.length > 0)
    await step('delete requests', async () => {
      await db.from('quote_requests').delete().in('id', ids).throwOnError()
    })
  let limitRows = 0
  if (hashes.length > 0)
    await step('delete rate_limits rows', async () => {
      const { data } = await db.from('rate_limits').delete().in('ip_hash', hashes).select('ip_hash').throwOnError()
      limitRows = data.length
    })
  // An outbox file is named after its idempotency key, so its name holds the request id.
  const outboxFiles = () => (existsSync(OUTBOX) ? readdirSync(OUTBOX).filter((f) => ids.some((id) => f.includes(id))) : [])
  await step('delete outbox mail', async () => {
    for (const f of outboxFiles()) rmSync(join(OUTBOX, f))
  })

  // Checks.
  if (ids.length > 0)
    await step('requests left', async () => {
      const { count } = await db.from('quote_requests').select('id', { count: 'exact', head: true }).in('id', ids).throwOnError()
      if (count) throw new Error(`${count} tracked requests remain`)
    })
  if (hashes.length > 0)
    await step('requests left from the test IPs', async () => {
      const { count } = await db.from('quote_requests').select('id', { count: 'exact', head: true }).in('ip_hash', hashes).throwOnError()
      if (count) throw new Error(`${count} requests from the test IPs remain`)
    })
  for (const id of ids)
    await step(`folder of ${id}`, async () => {
      // An upload still in flight can land after the first listing: delete it and list once more.
      if ((await listUploaded(db, id)).size === 0) return
      await deleteQuoteFolder(db, id)
      const left = (await listUploaded(db, id)).size
      if (left > 0) throw new Error(`${left} files remain`)
    })
  if (hashes.length > 0)
    await step('rate_limits rows left', async () => {
      // Every start counted against one of these IPs; none deleted means the server read another address.
      if (started > 0 && limitRows === 0) throw new Error('no rate_limits row matched the test IPs')
      const { count } = await db.from('rate_limits').select('ip_hash', { count: 'exact', head: true }).in('ip_hash', hashes).throwOnError()
      if (count) throw new Error(`${count} rate_limits rows remain`)
    })
  await step('outbox mail left', async () => {
    const left = outboxFiles().length
    if (left > 0) throw new Error(`${left} outbox files remain`)
  })

  quoteIds.clear()
  usedIps.clear()
  started = 0
  if (problems.length > 0) throw new Error(`e2e cleanup:\n${problems.join('\n')}`)
}
