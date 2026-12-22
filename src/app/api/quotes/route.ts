import { currentUser } from '@/lib/server/accounts/current-user'
import { getDeps } from '@/lib/server/deps'
import { handleStartQuote } from '@/lib/server/handlers/start-quote'

export async function POST(req: Request) {
  return handleStartQuote(req, getDeps(), currentUser)
}
