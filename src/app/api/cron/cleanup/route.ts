import { getDeps } from '@/lib/server/deps'
import { requireEnv } from '@/lib/server/env'
import { isAuthorizedCron, runCleanup } from '@/lib/server/handlers/cron'

// Seconds. A run cut short keeps what it deleted; the next daily run does the rest.
export const maxDuration = 60

/** Vercel Cron, once a day (vercel.json). */
export async function GET(req: Request) {
  if (!isAuthorizedCron(req, requireEnv('CRON_SECRET'))) return new Response(null, { status: 401 })
  return Response.json(await runCleanup(getDeps()))
}
