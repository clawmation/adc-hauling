import { getDeps } from '@/lib/server/deps'
import { requireEnv } from '@/lib/server/env'
import { isAuthorizedCron, runNotifyRetries } from '@/lib/server/handlers/cron'

// Seconds. Well inside the 4-minute claim lease, so a run cut off mid-send never overlaps the
// next attempt on the same request.
export const maxDuration = 60

/** Vercel Cron, every 5 minutes (vercel.json). */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req, requireEnv('CRON_SECRET'))) return new Response(null, { status: 401 })
  return Response.json(await runNotifyRetries(getDeps()))
}
