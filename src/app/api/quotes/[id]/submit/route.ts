import { after } from 'next/server'
import { currentUser } from '@/lib/server/accounts/current-user'
import { getDeps } from '@/lib/server/deps'
import { handleSubmitQuote } from '@/lib/server/handlers/submit-quote'

// Seconds. The emails sent by after() must finish inside this, well within the notify cron's
// 4-minute lease, so a slow send can't overlap a retry.
export const maxDuration = 30

export async function POST(req: Request, ctx: RouteContext<'/api/quotes/[id]/submit'>) {
  const { id } = await ctx.params
  const { response, afterSend } = await handleSubmitQuote(req, id, getDeps(), currentUser)
  if (afterSend) after(afterSend)
  return response
}
