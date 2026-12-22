import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import type { Deps } from '../deps'
import { notifyQuote } from '../notify'
import { deleteQuoteFolder } from '../photo-storage'
import { deleteOldRateLimits, deleteQuotes, failExhausted, listDueForNotify, listQuotesToDelete } from '../quotes-repo'

/** A request is retried once it has been `new` this long; the submit's own send gets the first try. */
const RETRY_AFTER_MS = 2 * 60_000
/** Rows one notify run takes, so a run fits in the route's maxDuration. */
const NOTIFY_BATCH = 20
const HEARTBEAT_TIMEOUT_MS = 10_000

/** True only for `authorization: Bearer <secret>` (as Vercel Cron sends it) with a non-empty secret. */
export function isAuthorizedCron(req: Request, secret: string): boolean {
  if (!secret) return false
  const given = Buffer.from(req.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * Fails requests that used every attempt, then takes one send attempt on each of up to 20
 * requests `new` for over 2 minutes, in the deps' scope. `failed` lists the requests that became
 * `failed` in this run only. A request whose attempt rejects is logged by id and skipped.
 */
export async function runNotifyRetries(deps: Deps): Promise<{ attempted: number; failed: string[] }> {
  const now = deps.now()
  const failed = await failExhausted(deps.db, now, deps.scope)
  const due = await listDueForNotify(deps.db, new Date(now.getTime() - RETRY_AFTER_MS), now, deps.scope, NOTIFY_BATCH)
  for (const id of due) {
    try {
      if ((await notifyQuote(id, deps)) === 'failed') failed.push(id)
    } catch (e) {
      console.error('notifyQuote failed', id, e instanceof Error ? e.name : typeof e)
    }
  }
  return { attempted: due.length, failed }
}

/**
 * Tells the heartbeat monitor the run happened: a GET when nothing failed, otherwise a POST to
 * `<url>/fail` naming the failed request ids (never customer data). Does nothing without a URL.
 * Gives up after 10 seconds; a failed ping is logged, never thrown, and the URL is never logged.
 */
export async function pingHeartbeat(url: string | null, failed: string[], fetchFn: typeof fetch): Promise<void> {
  if (!url) return
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort()
      reject(new DOMException('heartbeat ping timed out', 'TimeoutError'))
    }, HEARTBEAT_TIMEOUT_MS)
  })
  try {
    const ping =
      failed.length === 0
        ? fetchFn(url, { signal: abort.signal })
        : fetchFn(`${url}/fail`, {
            method: 'POST',
            headers: { 'content-type': 'text/plain; charset=utf-8' },
            body: `Quote requests that could not be emailed: ${failed.join(', ')}. Open Supabase, Table editor, quote_requests, status failed.`,
            signal: abort.signal,
          })
    const res = await Promise.race([ping, timeout])
    if (!res.ok) console.error('heartbeat ping failed', res.status)
  } catch (e) {
    console.error('heartbeat ping failed', e instanceof Error ? e.name : typeof e)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Deletes, in the deps' scope, `uploading` requests older than 3 hours and requests older than
 * 12 months, each with its photo folder first, then rate-limit windows over an hour old. Each
 * request is deleted on its own, so a run cut short keeps what it finished and the next run
 * picks up the rest.
 */
export async function runCleanup(deps: Deps): Promise<{ deleted: number }> {
  const now = deps.now()
  const ids = await listQuotesToDelete(deps.db, now, deps.scope)
  for (const id of ids) {
    await deleteQuoteFolder(deps.db, id)
    await deleteQuotes(deps.db, [id])
  }
  await deleteOldRateLimits(deps.db, now, deps.scope)
  return { deleted: ids.length }
}
