import { getDeps } from '@/lib/server/deps'
import { requireEnv } from '@/lib/server/env'
import { isAuthorizedCron, pingHeartbeat, runNotifyRetries } from '@/lib/server/handlers/cron'

// Seconds. Well inside the 4-minute claim lease, so a run cut off mid-send never overlaps the
// next attempt on the same request.
export const maxDuration = 60

/** Vercel Cron, every 5 minutes (vercel.json). */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req, requireEnv('CRON_SECRET'))) return new Response(null, { status: 401 })
  const deps = getDeps()
  const result = await runNotifyRetries(deps)
  await pingHeartbeat(deps.heartbeatUrl, result.failed, deps.fetchFn)
  return Response.json(result)
}
