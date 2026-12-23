import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import type { Deps } from '../deps'
import { notifyQuote } from '../notify'
import { deleteQuoteFolder } from '../photo-storage'
import {
  deleteOldRateLimits,
  deleteQuotes,
  failExhausted,
  listDueForNotify,
  listQuotesToDelete,
  listUnreportedFailures,
  markFailuresReported,
} from '../quotes-repo'

/** A request is retried once it has been `new` this long; the submit's own send gets the first try. */
const RETRY_AFTER_MS = 2 * 60_000
/** Rows one notify run lists at most. RUN_BUDGET_MS, not this, keeps the run inside maxDuration. */
const NOTIFY_BATCH = 20
/**
 * The notify loop starts no row after this much of the run. A row takes at most two 10 s sends
 * (plus a few database calls), and a report at most 10 s, so a run ends well inside 60 s.
 */
const RUN_BUDGET_MS = 20_000
const HEARTBEAT_TIMEOUT_MS = 10_000

/** True only for `authorization: Bearer <secret>` (as Vercel Cron and the Supabase timer send it) with a non-empty secret. */
export function isAuthorizedCron(req: Request, secret: string): boolean {
  if (!secret) return false
  const given = Buffer.from(req.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * One notify run, in the deps' scope:
 * 1. fails requests that used every attempt;
 * 2. reports every failed request not yet reported (including any a killed run left);
 * 3. takes one send attempt on each of up to 20 requests `new` for over 2 minutes, starting
 *    none after 20 s of the run (a request whose attempt rejects is logged by id and skipped),
 *    or on none while email is off;
 * 4. reports again, for what failed in step 3.
 * It sends the monitor's success GET only when email is on (if it was turned off by accident, the
 * monitor alerts) and both reports found nothing and worked, so a run
 * that failed to report, or did not finish, leaves a gap the monitor alerts on. `failed` lists
 * the ids reported in this run.
 */
export async function runNotifyRetries(deps: Deps): Promise<{ attempted: number; failed: string[] }> {
  const start = deps.now()
  await failExhausted(deps.db, start, deps.scope)
  const before = await reportFailures(deps, start)
  const due = deps.email
    ? await listDueForNotify(deps.db, new Date(start.getTime() - RETRY_AFTER_MS), start, deps.scope, NOTIFY_BATCH)
    : []
  let attempted = 0
  for (const id of due) {
    if (deps.now().getTime() - start.getTime() >= RUN_BUDGET_MS) break
    attempted++
    try {
      await notifyQuote(id, deps)
    } catch (e) {
      console.error('notifyQuote failed', id, e instanceof Error ? e.name : typeof e)
    }
  }
  const after = await reportFailures(deps, deps.now())
  const failed = [...before.reported, ...after.reported]
  if (before.ok && after.ok && failed.length === 0 && deps.email && deps.heartbeatUrl)
    await sendHeartbeat(deps.heartbeatUrl, {}, deps.fetchFn)
  return { attempted, failed }
}

/**
 * Posts the failed requests not yet reported (up to 50) to `<heartbeat url>/fail`, naming their
 * ids only, and records them as reported once the monitor answers 2xx. `ok` is false when there
 * was something to report and it was not reported and recorded: no URL, the monitor did not
 * accept it, or a database error. Errors are logged by name or status, never thrown.
 */
export async function reportFailures(deps: Deps, now: Date): Promise<{ reported: string[]; ok: boolean }> {
  let reported: string[] = []
  try {
    const ids = await listUnreportedFailures(deps.db, deps.scope)
    if (ids.length === 0) return { reported, ok: true }
    if (!deps.heartbeatUrl) return { reported, ok: false }
    const accepted = await sendHeartbeat(
      `${deps.heartbeatUrl}/fail`,
      {
        method: 'POST',
        headers: { 'content-type': 'text/plain; charset=utf-8' },
        body: `Quote requests that could not be emailed: ${ids.join(', ')}. Open Supabase, Table editor, quote_requests, status failed.`,
      },
      deps.fetchFn,
    )
    if (!accepted) return { reported, ok: false }
    reported = ids
    await markFailuresReported(deps.db, ids, now)
    return { reported, ok: true }
  } catch (e) {
    console.error('failure report failed', e instanceof Error ? e.name : typeof e)
    return { reported, ok: false }
  }
}

/**
 * One request to the heartbeat monitor; true when it answered 2xx. Gives up (and aborts) after
 * 10 seconds. A failure is logged by error name or status, never thrown; the URL is never logged.
 */
async function sendHeartbeat(url: string, init: RequestInit, fetchFn: typeof fetch): Promise<boolean> {
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort()
      reject(new DOMException('heartbeat ping timed out', 'TimeoutError'))
    }, HEARTBEAT_TIMEOUT_MS)
  })
  try {
    const res = await Promise.race([fetchFn(url, { ...init, signal: abort.signal }), timeout])
    if (!res.ok) console.error('heartbeat ping failed', res.status)
    return res.ok
  } catch (e) {
    console.error('heartbeat ping failed', e instanceof Error ? e.name : typeof e)
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Deletes, in the deps' scope, `uploading` requests older than 5 hours and requests older than
 * 12 months, each with its photo folder first, then rate-limit windows over an hour old. Each
 * request is deleted on its own, so a run cut short keeps what it finished and the next run
 * picks up the rest. A request that fails is logged by id and error name and left for the next
 * run; the others and the rate limits are still cleaned, and the run then throws, so it shows
 * as failed.
 */
export async function runCleanup(deps: Deps): Promise<{ deleted: number }> {
  const now = deps.now()
  const ids = await listQuotesToDelete(deps.db, now, deps.scope)
  let deleted = 0
  for (const id of ids) {
    try {
      await deleteQuoteFolder(deps.db, id)
      await deleteQuotes(deps.db, [id])
      deleted++
    } catch (e) {
      console.error('cleanup failed', id, e instanceof Error ? e.name : typeof e)
    }
  }
  await deleteOldRateLimits(deps.db, now, deps.scope)
  if (deleted < ids.length) throw new Error(`cleanup: ${ids.length - deleted} of ${ids.length} requests could not be deleted`)
  return { deleted }
}
